(function () {
'use strict';
/* v5.32: внутри Hub убираем дублирующий заголовок книги, чтобы не было
   второй строки «Живая математика» под шапкой модуля. */
try {
  if (window.self !== window.top) document.documentElement.setAttribute('data-embedded', '');
} catch (e) {
  document.documentElement.setAttribute('data-embedded', '');
}

/* ============ конфигурация ============ */
var DATA_BASE = 'data/perelman/';
var DATA_URL = DATA_BASE + 'app_data.json';
var DEFAULT_YEAR = 2002;
var KEY = {
  profiles: 'perelman.profiles.v1',
  active: 'perelman.activeProfile.v1',
  theme: 'perelman.theme.v1',
  last: 'perelman.lastRoute.v1',
  welcomed: 'perelman.welcomed.v1',
  status: function (id) { return 'perelman.status.v1.' + id; },
  unlocked: 'perelman.unlocked.v1'
};
var STATUS_LABEL = {
  none: 'Не начато', solving: 'Решаю',
  solved: 'Решено самостоятельно', peeked: 'Посмотрел ответ'
};
var STATUS_BTN = { none: 'Не начато', solving: 'Решаю', solved: 'Решено сам', peeked: 'Смотрел ответ' };
var STATUS_KEYS = ['none', 'solving', 'solved', 'peeked'];

/* ============ хранилище ============ */
function lsGet(k, d) {
  try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; }
}
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
function ssGet(k, d) {
  try { var v = sessionStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; }
}
function ssSet(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
/* v5.61: sessionStorage в PWA-iframe может бросать или обнуляться. Зеркало в
   памяти гарантирует, что открытый ответ сразу виден до перезагрузки. */
var memUnlocked = [];

/* ============ состояние ============ */
var S = {
  data: null, halls: [], tasks: [], byNumber: new Map(), hallOfTask: new Map(),
  hallById: new Map(), footnotes: {},
  profiles: [], activeId: 'p1', statuses: {}
};

function loadProfiles() {
  var p = lsGet(KEY.profiles, null);
  if (!Array.isArray(p) || !p.length) {
    p = [{ id: 'p1', name: 'Читатель', year: DEFAULT_YEAR }];
    lsSet(KEY.profiles, p);
  }
  S.profiles = p;
  var a = lsGet(KEY.active, p[0].id);
  S.activeId = p.some(function (x) { return x.id === a; }) ? a : p[0].id;
  S.statuses = lsGet(KEY.status(S.activeId), {});
}
function profile() {
  return S.profiles.find(function (p) { return p.id === S.activeId; }) || S.profiles[0];
}
function saveProfiles() { lsSet(KEY.profiles, S.profiles); lsSet(KEY.active, S.activeId); }

/* ============ утилиты ============ */
function h(tag, attrs) {
  var e = document.createElement(tag);
  if (attrs) {
    Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    });
  }
  for (var i = 2; i < arguments.length; i++) append(e, arguments[i]);
  return e;
}
function append(e, c) {
  if (c == null || c === false) return;
  if (Array.isArray(c)) { c.forEach(function (x) { append(e, x); }); return; }
  e.append(c.nodeType ? c : document.createTextNode(String(c)));
}
function svg(inner) {
  var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none');
  s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2');
  s.setAttribute('aria-hidden', 'true');
  /* v5.6 (Zero-XSS): иконки — статические строки, но собираем узлы парсером,
     без прямой вставки разметки; чужие данные сюда не попадают. */
  try {
    var doc = new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg">' + inner + '</svg>', 'image/svg+xml');
    Array.prototype.forEach.call(doc.documentElement.childNodes, function (child) {
      s.appendChild(document.importNode(child, true));
    });
  } catch (err) { /* пустая иконка лучше падения приложения */ }
  return s;
}
var ICONS = {
  book: '<rect x="4" y="4" width="16" height="16"/><path d="M4 12h16M12 4v16"/>',
  tasks: '<circle cx="12" cy="12" r="8"/><path d="M8 12h8M12 8v8"/>',
  progress: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  profile: '<path d="M4 20 12 4l8 16z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
  moon: '<path d="M20 14A8 8 0 1 1 10 4a6 6 0 0 0 10 10z"/>',
  auto: '<circle cx="12" cy="12" r="8"/><path d="M12 4v16" /><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>'
};
function esc(s) { return String(s == null ? '' : s); }
function num(n) { return String(n); }
/* v5.32: номер задачи берём из подписи книги, если он там указан. Это
   убирает сдвиг «+1» между служебным number и номером на экспонате. */
function taskBookNumber(t) {
  var label = String(t && t.book_label || '');
  var m = label.match(/(?:^|\s)№\s*(\d+)/) || label.match(/^\s*(\d+)\s*[.)]/);
  if (!m) {
    var title = String(t && t.title || '');
    m = title.match(/^\s*(\d+)\s*[.)]/);
  }
  return m ? m[1] : String(t && t.number != null ? t.number : '');
}
function stripTaskLead(text) {
  return String(text == null ? '' : text)
    .replace(/^\s*(?:№\s*\d+|\d+\s*[.)])\s*[-–—:]?\s*/, '')
    .trim();
}
function taskMainTitle(t) {
  var title = stripTaskLead(t && t.title);
  if (title) return title;
  var label = stripTaskLead(t && t.book_label);
  if (label) return label;
  return 'Задача ' + taskBookNumber(t);
}
function taskSubtitle(t, main) {
  var label = stripTaskLead(t && t.book_label);
  return label && label !== main ? label : '';
}
function toast(msg) {
  var t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(function () { t.classList.remove('show'); }, 2000);
}
function plural(n, one, few, many) {
  var m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

/* ============ задачи и статусы ============ */
function hasSolution(t) {
  return typeof t.has_solution === 'boolean' ? t.has_solution : (t.solution_blocks || []).length > 0;
}
function statusOf(n) { return S.statuses[n] || 'none'; }
function setStatus(n, st) {
  if (st === 'none') delete S.statuses[n]; else S.statuses[n] = st;
  lsSet(KEY.status(S.activeId), S.statuses);
}
/* v5.61: год и номер складываем как ЧИСЛА. Раньше строка «2002» плюс «15»
   давала «200215», и верный пароль не подходил никогда. */
function passwordYear() {
  var year = Number(profile() && profile().year);
  return isFinite(year) && year > 0 ? year : NaN;
}
function passwordCandidates(t) {
  var out = [];
  var year = passwordYear();
  function push(value) {
    var n = Number(value);
    if (!isFinite(n) || n <= 0) return;
    var text = String(n);
    if (out.indexOf(text) === -1) out.push(text);
  }
  if (isFinite(year)) {
    push(year + Number(taskBookNumber(t)));
    var raw = Number(t && t.number);
    if (isFinite(raw) && raw > 0 && String(raw) !== String(taskBookNumber(t))) push(year + raw);
  }
  return out;
}
function expectedPassword(t) { var list = passwordCandidates(t); return list.length ? list[0] : ''; }
function passwordMatches(t, value) {
  var clean = String(value == null ? '' : value).replace(/\s+/g, '').trim();
  return passwordCandidates(t).indexOf(clean) !== -1;
}
function unlockKey(t) { return S.activeId + ':' + t.number; }
function unlockedKeys() {
  var stored = ssGet(KEY.unlocked, []);
  var list = Array.isArray(stored) ? stored.slice() : [];
  for (var i = 0; i < memUnlocked.length; i++) {
    if (list.indexOf(memUnlocked[i]) === -1) list.push(memUnlocked[i]);
  }
  return list;
}
function isUnlocked(t) { return unlockedKeys().indexOf(unlockKey(t)) !== -1; }
function setUnlocked(t, on) {
  var key = unlockKey(t);
  var list = unlockedKeys().filter(function (x) { return x !== key; });
  if (on) list.push(key);
  memUnlocked = list.slice();
  ssSet(KEY.unlocked, list);
}
function clearUnlockedFor(pid) {
  var list = unlockedKeys().filter(function (x) { return x.indexOf(pid + ':') !== 0; });
  memUnlocked = list.slice();
  ssSet(KEY.unlocked, list);
}
function firstText(blocks) {
  for (var i = 0; i < (blocks || []).length; i++) {
    var b = blocks[i];
    if ((b.type === 'paragraph' || b.type === 'verse') && b.text) return b.text;
  }
  return '';
}

/* ============ данные ============ */
function buildModel(data) {
  S.data = data; S.footnotes = data.footnotes || {};
  S.halls = []; S.tasks = [];
  function walk(sec, inherited) {
    var title = sec.title || inherited || '';
    var items = new Map((sec.items || []).map(function (i) { return [i.id, i]; }));
    var subs = new Map((sec.sections || []).map(function (s) { return [s.id, s]; }));
    var cur = null, count = 0;
    (sec.order || []).forEach(function (e) {
      if (e.type === 'item') {
        var it = items.get(e.id);
        if (!it) return;
        if (!cur) {
          count++;
          cur = { id: count === 1 ? sec.id : sec.id + '~' + count, title: title, items: [] };
          S.halls.push(cur);
        }
        cur.items.push(it);
      } else {
        cur = null;
        var child = subs.get(e.id);
        if (child) walk(child, title);
      }
    });
  }
  (data.sections || []).forEach(function (s) { walk(s, ''); });
  S.halls.forEach(function (hall, i) {
    hall.index = i + 1;
    if (!hall.title) hall.title = 'Зал ' + (i + 1);
    hall.taskCount = 0;
    S.hallById.set(hall.id, hall);
    hall.items.forEach(function (it) {
      if (it.type === 'task') {
        S.tasks.push(it); S.hallOfTask.set(it.number, hall); hall.taskCount++;
      }
    });
  });
  S.tasks.sort(function (a, b) { return a.number - b.number; });
  S.tasks.forEach(function (t) { S.byNumber.set(t.number, t); });
}

/* ============ безопасный inline-HTML ============ */
var INLINE_OK = { EM: 1, STRONG: 1, SUP: 1, SUB: 1, S: 1, CODE: 1, I: 1, B: 1, BR: 1 };
function cleanInto(src, dst) {
  src.childNodes.forEach(function (n) {
    if (n.nodeType === 3) { dst.append(document.createTextNode(n.nodeValue)); return; }
    if (n.nodeType !== 1) return;
    var tag = n.tagName;
    if (INLINE_OK[tag]) {
      var el = document.createElement(tag.toLowerCase());
      cleanInto(n, el); dst.append(el);
    } else if (tag === 'IMG') {
      var s = n.getAttribute('src') || '';
      if (/^images\/[\w.\-]+$/.test(s)) {
        dst.append(h('img', { class: 'inline-img', src: DATA_BASE + s, alt: n.getAttribute('alt') || '', loading: 'lazy' }));
      }
    } else {
      cleanInto(n, dst);
    }
  });
}
function inlineNode(block, parent) {
  var html = block.html != null ? block.html : esc(block.text);
  var doc = new DOMParser().parseFromString('<body>' + html + '</body>', 'text/html');
  cleanInto(doc.body, parent);
  var f = parent.firstChild;
  if (f && f.nodeType === 3 && /^\s*[-–]\s/.test(f.nodeValue)) {
    f.nodeValue = f.nodeValue.replace(/^\s*[-–]\s/, '— ');
  }
  return parent;
}

/* ============ рендер блоков ============ */
function renderBlocks(blocks, into) {
  (blocks || []).forEach(function (b) {
    var el = null;
    switch (b.type) {
      case 'paragraph': {
        var text = b.text || '';
        var eq = text.length <= 60 && text.indexOf('=') !== -1 && !/[А-Яа-я]{4,}\s+[А-Яа-я]{4,}/.test(text);
        el = inlineNode(b, h('p', { class: 'para' + (eq ? ' eq' : '') }));
        break;
      }
      case 'verse': el = inlineNode(b, h('p', { class: 'verse' })); break;
      case 'heading': el = inlineNode(b, h('h4', { class: 'subhead' })); break;
      case 'image': el = renderImage(b); break;
      case 'table': el = renderTable(b); break;
      default: return;
    }
    if (el) into.append(el);
    if (b.footnotes && b.footnotes.length) into.append(renderFootnotes(b.footnotes));
  });
  return into;
}
function renderImage(b) {
  if (!b.src) return null;
  var url = DATA_BASE + b.src;
  var alt = b.caption || 'Иллюстрация';
  var fig = h('figure', { class: 'plate' },
    h('button', { class: 'zoom', type: 'button', 'aria-label': 'Увеличить: ' + alt, 'data-src': url, 'data-alt': alt },
      h('img', { src: url, alt: alt, loading: 'lazy', decoding: 'async' })));
  if (b.caption) fig.append(h('figcaption', { text: b.caption }));
  return fig;
}
function renderTable(b) {
  var tbl = h('table');
  (b.rows || []).forEach(function (row) {
    var tr = h('tr');
    row.forEach(function (c) {
      var td = h(c.header ? 'th' : 'td', { colspan: c.colspan > 1 ? c.colspan : null, rowspan: c.rowspan > 1 ? c.rowspan : null });
      inlineNode(c, td); tr.append(td);
    });
    tbl.append(tr);
  });
  return h('div', { class: 'tbl-wrap' }, tbl);
}
function renderFootnotes(ids) {
  var wrap = h('div');
  ids.forEach(function (id) {
    var fn = S.footnotes[id];
    if (!fn) return;
    var d = h('details', { class: 'fn' }, h('summary', { text: 'Примечание ' + (fn.title || id.replace(/\D+/g, '')) }));
    renderBlocks(fn.blocks, d);
    wrap.append(d);
  });
  return wrap;
}

/* ============ шапка и навигация ============ */
var TABS = [
  { href: '#/', name: 'book', label: 'Книга', icon: 'book' },
  { href: '#/tasks', name: 'tasks', label: 'Задачи', icon: 'tasks' },
  { href: '#/progress', name: 'progress', label: 'Прогресс', icon: 'progress' },
  { href: '#/profile', name: 'profile', label: 'Профиль', icon: 'profile' }
];
function renderTabbar(active) {
  var nav = document.getElementById('tabbar');
  nav.replaceChildren();
  TABS.forEach(function (t) {
    var a = h('a', { class: 'tab', href: t.href }, svg(ICONS[t.icon]), h('span', { text: t.label }));
    if (t.name === active) a.setAttribute('aria-current', 'page');
    nav.append(a);
  });
}
function renderWho() {
  var p = profile();
  var who = document.getElementById('who');
  who.textContent = (p.name || 'Я').slice(0, 2);
  who.title = p.name + ', ' + p.year;
}
function getTheme() { return lsGet(KEY.theme, 'auto'); }
/* v5.82 (5.A): внутри MONOLITH книга наследует палитру Хаба (12 тем),
   собственный переключатель День/Ночь больше не спорит с хостом. */
function embedded() { try { return window.parent && window.parent !== window; } catch (e) { return false; } }
function applyTheme(t) {
  var root = document.documentElement;
  var theme = embedded() ? 'auto' : (t === 'light' || t === 'dark' ? t : 'auto');
  root.setAttribute('data-theme', theme);
  var dark = root.getAttribute('data-mode') === 'dark' ||
    (!embedded() && t === 'dark') ||
    (theme === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  var meta = document.getElementById('meta-theme');
  if (meta) meta.setAttribute('content', dark ? '#0b0b0c' : '#f1ede4');
  var btn = document.getElementById('theme-btn');
  if (!btn) return;
  btn.replaceChildren(svg(t === 'light' ? ICONS.sun : t === 'dark' ? ICONS.moon : ICONS.auto));
  btn.setAttribute('aria-label', 'Тема: ' + themeName(t) + '. Нажмите, чтобы сменить');
}

/* Приём палитры из Хаба: тот же MATH_THEME_STYLE_ID, что и при прямой
   инъекции, поэтому стиль не дублируется. */
function applyHostTheme(data) {
  if (!data || data.type !== 'hub:math-theme') return;
  var css = typeof data.css === 'string' ? data.css : '';
  if (!css || css.length > 60000) return;
  var id = typeof data.styleId === 'string' && data.styleId ? data.styleId : 'hub-math-theme';
  var node = document.getElementById(id);
  if (!node) { node = document.createElement('style'); node.id = id; (document.head || document.documentElement).appendChild(node); }
  node.textContent = css;
  var root = document.documentElement;
  root.setAttribute('data-theme', 'auto');
  root.setAttribute('data-mode', data.mode === 'dark' ? 'dark' : 'light');
  var meta = document.getElementById('meta-theme');
  if (meta) meta.setAttribute('content', data.mode === 'dark' ? '#0b0b0c' : '#f1ede4');
}
if (typeof window !== 'undefined') window.addEventListener('message', function (event) {
  try { applyHostTheme(event.data); } catch (e) {}
});
function themeName(t) { return t === 'light' ? 'Галерея' : t === 'dark' ? 'Ночной зал' : 'Авто'; }
function cycleTheme() {
  var order = ['auto', 'light', 'dark'];
  var next = order[(order.indexOf(getTheme()) + 1) % 3];
  lsSet(KEY.theme, next); applyTheme(next); toast('Тема: ' + themeName(next));
}

/* ============ экраны ============ */
function screen(cls) { return h('div', { class: 'enter ' + (cls || '') }); }
function pager(prev, next, hrefOf, labelOf, subOf) {
  var l = prev ? h('a', { href: hrefOf(prev) }, '← ' + labelOf(prev), h('small', { text: subOf(prev) })) : h('a', { class: 'off', href: '#/', 'aria-hidden': 'true', tabindex: '-1' });
  var r = next ? h('a', { href: hrefOf(next) }, labelOf(next) + ' →', h('small', { text: subOf(next) })) : h('a', { class: 'off', href: '#/', 'aria-hidden': 'true', tabindex: '-1' });
  return h('div', { class: 'pager' }, l, r);
}

function viewHome() {
  var root = screen();
  var total = S.tasks.length;
  var done = S.tasks.filter(function (t) { return statusOf(t.number) !== 'none'; }).length;
  var cover = S.data.book && S.data.book.cover;
  var hero = h('section', { class: 'hero' },
    h('div', { class: 'hero-art', 'aria-hidden': 'true' }, h('i', { class: 's1' }), h('i', { class: 's2' }), h('i', { class: 's3' }), h('i', { class: 's4' })),
    h('div', { class: 'hero-copy' },
      h('p', { class: 'eyebrow', text: 'Галерея головоломок' }),
      h('h1', { class: 'h1', text: 'Живая математика' }),
      h('p', { class: 'by', text: 'Я. И. Перельман' })));
  root.append(hero);
  root.append(h('div', { class: 'stats' },
    h('div', { class: 'stat' }, h('b', { text: S.halls.length }), h('span', { text: 'залов' })),
    h('div', { class: 'stat' }, h('b', { text: total }), h('span', { text: plural(total, 'задача', 'задачи', 'задач') })),
    h('div', { class: 'stat' }, h('b', { text: done }), h('span', { text: 'начато' }))));
  var last = lsGet(KEY.last, null);
  var row = h('div', { class: 'btn-row' });
  if (last && /^#\/(hall|task)\//.test(last)) row.append(h('a', { class: 'btn red', href: last, text: 'Продолжить' }));
  row.append(h('a', { class: 'btn' + (row.children.length ? ' ghost' : ''), href: '#/hall/' + encodeURIComponent(S.halls[0].id), text: 'С начала' }));
  row.append(h('a', { class: 'btn ghost', href: '#/tasks', text: 'Все задачи' }));
  root.append(row);
  root.append(h('hr', { class: 'rule' }), h('h2', { class: 'h2', text: 'Залы' }));
  var ul = h('ul', { class: 'halls' });
  S.halls.forEach(function (hall) {
    ul.append(h('li', null, h('a', { class: 'hall-link', href: '#/hall/' + encodeURIComponent(hall.id) },
      h('span', { class: 'hall-no', text: String(hall.index).padStart(2, '0') }),
      h('span', { class: 'hall-title', text: hall.title }),
      h('span', { class: 'hall-meta', text: hall.taskCount ? hall.taskCount + ' ' + plural(hall.taskCount, 'задача', 'задачи', 'задач') : 'текст' }))));
  });
  root.append(ul);
  if (cover) {
    root.append(h('hr', { class: 'rule' }));
    root.append(renderImage({ src: cover, caption: 'Обложка издания' }));
  }
  return root;
}

function viewHall(id) {
  var hall = S.hallById.get(id);
  if (!hall) return viewNotFound();
  var root = screen('reader');
  root.append(h('p', { class: 'eyebrow', text: 'Зал ' + String(hall.index).padStart(2, '0') }),
    h('h1', { class: 'h1', text: hall.title }));
  hall.items.forEach(function (it) {
    if (it.type === 'note') {
      var card = h('article', { class: 'note-card' });
      if (it.title) card.append(h('h3', { class: 'note-title', text: it.title }));
      renderBlocks(it.blocks, card);
      root.append(card);
    } else {
      root.append(taskCard(it));
    }
  });
  var i = S.halls.indexOf(hall);
  root.append(pager(S.halls[i - 1], S.halls[i + 1],
    function (x) { return '#/hall/' + encodeURIComponent(x.id); },
    function (x) { return 'Зал ' + String(x.index).padStart(2, '0'); },
    function (x) { return x.title; }));
  return root;
}
function taskCard(t) {
  var st = statusOf(t.number);
  var a = h('a', { class: 'task-card', href: '#/task/' + t.number },
    h('span', { class: 'tile s-' + st, text: taskBookNumber(t) }),
    h('span', { class: 'body' },
      h('span', { class: 'lbl', text: taskMainTitle(t) }),
      h('span', { class: 'pv', text: firstText(t.task_blocks) }),
      st !== 'none' ? h('span', { class: 'chip s-' + st, text: STATUS_LABEL[st] }) : null));
  return a;
}

function viewTask(n, tab) {
  var t = S.byNumber.get(n);
  if (!t) return viewNotFound();
  var hall = S.hallOfTask.get(n);
  var root = screen('reader');
  var shownNo = taskBookNumber(t);
  var tile = h('span', { class: 'tile big s-' + statusOf(n), text: shownNo, 'aria-label': 'Задача номер ' + shownNo });
  var statusSeg = h('div', { class: 'seg status', role: 'group', 'aria-label': 'Статус задачи' });
  var panel = h('div', { class: 'panel', id: 'panel' });
  var segTabs = h('div', { class: 'seg', role: 'tablist' });
  var cur = tab === 'solution' ? 'solution' : 'task';

  function paintStatus() {
    var st = statusOf(n);
    tile.className = 'tile big s-' + st;
    statusSeg.replaceChildren();
    STATUS_KEYS.forEach(function (k) {
      statusSeg.append(h('button', {
        type: 'button', class: 's-' + k, 'aria-pressed': String(k === st), text: STATUS_BTN[k],
        onclick: function () { setStatus(n, k); paintStatus(); toast(STATUS_LABEL[k]); }
      }));
    });
  }
  function paintTabs() {
    segTabs.replaceChildren();
    [['task', 'Задание'], ['solution', 'Ответ / Решение']].forEach(function (x) {
      segTabs.append(h('button', {
        type: 'button', role: 'tab', 'aria-selected': String(cur === x[0]), text: x[1],
        onclick: function () { if (cur !== x[0]) { cur = x[0]; paintTabs(); paintPanel(); syncUrl(); } }
      }));
    });
  }
  function syncUrl() {
    var u = '#/task/' + n + (cur === 'solution' ? '?tab=solution' : '');
    try { history.replaceState(null, '', u); } catch (e) {}
    lsSet(KEY.last, u);
  }
  function paintPanel() {
    panel.replaceChildren();
    var box = h('div', { class: 'enter' });
    if (cur === 'task') {
      renderBlocks(t.task_blocks, box);
      if (!(t.task_blocks || []).length) box.append(h('div', { class: 'info-panel' }, h('p', { text: 'Для этой задачи нет текста условия.' })));
    } else {
      renderSolution(t, box, function () { paintStatus(); paintPanel(); });
    }
    panel.append(box);
  }

  root.append(h('div', { class: 'task-head' }, tile,
    h('div', { class: 'meta' },
      h('p', { class: 'eyebrow', text: 'Экспонат № ' + shownNo }),
      h('h1', { class: 'ttl', text: taskMainTitle(t) }),
      hall ? h('a', { class: 'sec', href: '#/hall/' + encodeURIComponent(hall.id), text: 'Зал ' + String(hall.index).padStart(2, '0') + ' · ' + hall.title }) : null)));
  root.append(statusSeg, segTabs, panel);
  var i = S.tasks.indexOf(t);
  root.append(pager(S.tasks[i - 1], S.tasks[i + 1],
    function (x) { return '#/task/' + x.number; },
    function (x) { return '№ ' + taskBookNumber(x); },
    function (x) { return taskMainTitle(x); }));
  paintStatus(); paintTabs(); paintPanel(); syncUrl();
  return root;
}

function renderSolution(t, box, rerender) {
  if (!hasSolution(t)) {
    var st = t.solution_status || '';
    var head = st === 'inline_in_story' ? 'Ответ внутри рассказа'
      : st === 'missing_in_book' ? 'В книге нет отдельного решения'
      : 'Отдельного решения нет';
    var body = t.solution_note ||
      (st === 'inline_in_story'
        ? 'Расчёты и вывод приведены прямо в тексте — читайте вкладку «Задание».'
        : 'В исходном тексте книги для этой задачи нет отдельного решения.');
    box.append(h('div', { class: 'info-panel' }, h('b', { text: head }), h('p', { text: body })));
    return;
  }
  if (isUnlocked(t)) {
    var bar = h('div', { class: 'reveal-bar' }, h('span', { text: 'Ответ / Решение' }),
      h('button', { type: 'button', text: 'Скрыть ответ', onclick: function () { setUnlocked(t, false); rerender(); } }));
    var rev = h('div', { class: 'reveal' }, bar);
    renderBlocks(t.solution_blocks, rev);
    box.append(rev);
    return;
  }
  box.append(lockPanel(t, rerender));
}

function lockPanel(t, rerender) {
  var input = h('input', {
    type: 'text', inputmode: 'numeric', pattern: '[0-9]*', autocomplete: 'off', autocorrect: 'off',
    maxlength: '5', enterkeyhint: 'go', 'aria-label': 'Пароль', placeholder: '••••', name: 'pw'
  });
  var msg = h('p', { class: 'msg', role: 'alert' });
  var lock = h('div', { class: 'lock' });
  var form = h('form', {
    onsubmit: function (e) {
      e.preventDefault();
      var v = String(input.value || '').replace(/\s+/g, '').trim().replace(/\D/g, '');
      if (passwordMatches(t, v)) {
        setUnlocked(t, true);
        var s = statusOf(t.number);
        if (s === 'none' || s === 'solving') { setStatus(t.number, 'peeked'); toast('Отмечено: посмотрел ответ'); }
        lock.classList.add('opening');
        setTimeout(rerender, 420);
      } else {
        msg.textContent = 'Код не подошёл. Проверьте год рождения в профиле и номер задачи.';
        lock.classList.remove('shake'); void lock.offsetWidth; lock.classList.add('shake');
        input.value = ''; input.focus();
      }
    }
  }, input, h('button', { class: 'btn', type: 'submit', text: 'Открыть' }));
  var year = passwordYear();
  var formula = isFinite(year)
    ? 'Пароль: год рождения из профиля (' + year + ') + номер задачи (' + taskBookNumber(t) + ').'
    : 'В профиле не указан год рождения — откройте профиль и задайте его, иначе пароль не сложится.';
  lock.append(
    h('h2', { class: 'h2', text: 'Ответ скрыт' }),
    h('p', { class: 'hint', text: 'Введите пароль джентльмена, чтобы открыть решение задачи № ' + taskBookNumber(t) + '.' }),
    h('p', { class: 'hint lock-formula', text: formula }),
    form, msg,
    h('details', { class: 'hint' }, h('summary', { text: 'Подсказка' }),
      h('span', { text: 'Пароль = год рождения + номер задачи. Год рождения задаётся в профиле (сейчас — профиль «' + profile().name + '»).' })));
  return lock;
}

function viewTasks(q) {
  var f = q.get('f') || 'all', query = (q.get('q') || '').trim().toLowerCase();
  var root = screen();
  root.append(h('p', { class: 'eyebrow', text: 'Каталог' }), h('h1', { class: 'h1', text: 'Задачи' }));
  var search = h('input', { class: 'search', type: 'search', placeholder: 'Номер или название', value: query, 'aria-label': 'Поиск по задачам', enterkeyhint: 'search' });
  var chips = h('div', { class: 'filters', role: 'group', 'aria-label': 'Фильтр по статусу' });
  var list = h('ul', { class: 'rows' });
  var counter = h('p', { class: 'eyebrow' });
  var filters = [['all', 'Все'], ['none', 'Не начато'], ['solving', 'Решаю'], ['solved', 'Решено сам'], ['peeked', 'Смотрел ответ']];
  function paint() {
    chips.replaceChildren();
    filters.forEach(function (x) {
      chips.append(h('button', { class: 'fchip', type: 'button', 'aria-pressed': String(f === x[0]), text: x[1], onclick: function () { f = x[0]; sync(); paint(); } }));
    });
    var qq = search.value.trim().toLowerCase();
    var rows = S.tasks.filter(function (t) {
      if (f !== 'all' && statusOf(t.number) !== f) return false;
      if (!qq) return true;
      return String(t.number) === qq || taskBookNumber(t) === qq || (t.book_label || '').toLowerCase().indexOf(qq) !== -1 || (t.title || '').toLowerCase().indexOf(qq) !== -1;
    });
    counter.textContent = 'Найдено: ' + rows.length;
    list.replaceChildren();
    if (!rows.length) list.append(h('li', { class: 'empty', text: 'Ничего не найдено' }));
    rows.forEach(function (t) {
      var st = statusOf(t.number), hall = S.hallOfTask.get(t.number);
      var main = taskMainTitle(t);
      var sub = taskSubtitle(t, main);
      var meta = (sub ? sub + ' · ' : '') + (hall ? 'зал ' + hall.index : '');
      list.append(h('li', null, h('a', { class: 'row', href: '#/task/' + t.number },
        h('span', { class: 'no', text: taskBookNumber(t) }),
        h('span', null, h('span', { class: 't', text: main }),
          meta ? h('div', { class: 'h', text: meta.replace(/ · $/, '') }) : null),
        h('span', { class: 'dot s-' + st, title: STATUS_LABEL[st], role: 'img', 'aria-label': STATUS_LABEL[st] }))));
    });
  }
  function sync() {
    var p = new URLSearchParams();
    if (f !== 'all') p.set('f', f);
    if (search.value.trim()) p.set('q', search.value.trim());
    try { history.replaceState(null, '', '#/tasks' + (p.toString() ? '?' + p : '')); } catch (e) {}
  }
  search.addEventListener('input', function () { sync(); paint(); });
  root.append(search, chips, counter, list);
  paint();
  return root;
}

function viewProgress() {
  var root = screen();
  var total = S.tasks.length, c = { solving: 0, solved: 0, peeked: 0, none: 0 };
  S.tasks.forEach(function (t) { c[statusOf(t.number)]++; });
  root.append(h('p', { class: 'eyebrow', text: profile().name }), h('h1', { class: 'h1', text: 'Прогресс' }));
  var bar = h('div', { class: 'bar', role: 'img', 'aria-label': 'Шкала прогресса' });
  ['solved', 'peeked', 'solving'].forEach(function (k) { if (c[k]) bar.append(h('i', { class: 'b-' + k, style: 'width:' + (c[k] / total * 100) + '%' })); });
  root.append(bar);
  var counts = h('div', { class: 'counts' });
  ['solved', 'peeked', 'solving', 'none'].forEach(function (k) {
    counts.append(h('a', { class: 'count s-' + k, href: '#/tasks?f=' + k }, h('b', { text: c[k] }), h('span', { text: STATUS_LABEL[k] })));
  });
  root.append(counts, h('hr', { class: 'rule' }), h('h2', { class: 'h2', text: 'Карта экспозиции' }));
  var grid = h('div', { class: 'grid' });
  S.tasks.forEach(function (t) {
    grid.append(h('a', { class: 'cell s-' + statusOf(t.number), href: '#/task/' + t.number, text: taskBookNumber(t), 'aria-label': 'Задача ' + taskBookNumber(t) + ': ' + STATUS_LABEL[statusOf(t.number)] }));
  });
  root.append(grid, h('hr', { class: 'rule' }),
    h('button', {
      class: 'btn ghost', type: 'button', text: 'Сбросить прогресс профиля',
      onclick: function () {
        if (confirm('Сбросить все отметки статусов для профиля «' + profile().name + '»?')) {
          S.statuses = {}; lsSet(KEY.status(S.activeId), S.statuses); clearUnlockedFor(S.activeId); render();
        }
      }
    }));
  return root;
}

function viewProfile() {
  var root = screen();
  root.append(h('p', { class: 'eyebrow', text: 'Читатель' }), h('h1', { class: 'h1', text: 'Профиль' }));
  var list = h('ul', { class: 'profile-list' });
  var form = h('div');
  function paint() {
    list.replaceChildren();
    S.profiles.forEach(function (p) {
      list.append(h('li', { class: 'profile-item', 'aria-current': String(p.id === S.activeId) },
        h('button', { class: 'pick', type: 'button', onclick: function () { switchProfile(p.id); } },
          h('span', { class: 'radio' }),
          h('span', null, h('div', { class: 'pname', text: p.name }), h('div', { class: 'pyear', text: 'Год рождения: ' + p.year }))),
        S.profiles.length > 1 ? h('button', { class: 'small-btn', type: 'button', text: 'Удалить', onclick: function () { removeProfile(p.id); } }) : null));
    });
    form.replaceChildren();
    var p = profile();
    var name = h('input', { id: 'f-name', type: 'text', value: p.name, maxlength: '20', autocomplete: 'off' });
    var year = h('input', { id: 'f-year', type: 'text', inputmode: 'numeric', pattern: '[0-9]*', maxlength: '4', value: String(p.year), autocomplete: 'off' });
    form.append(
      h('h2', { class: 'h2', text: 'Текущий профиль' }),
      h('div', { class: 'field' }, h('label', { for: 'f-name', text: 'Имя' }), name),
      h('div', { class: 'field' }, h('label', { for: 'f-year', text: 'Год рождения (4 цифры)' }), year),
      h('div', { class: 'btn-row' },
        h('button', {
          class: 'btn red', type: 'button', text: 'Сохранить',
          onclick: function () {
            var y = parseInt(year.value, 10);
            if (!/^\d{4}$/.test(year.value) || y < 1900 || y > 2100) { toast('Год: от 1900 до 2100'); year.focus(); return; }
            p.name = name.value.trim() || 'Читатель'; p.year = y;
            clearUnlockedFor(p.id); saveProfiles(); renderWho(); paint(); toast('Сохранено');
          }
        }),
        h('button', { class: 'btn ghost', type: 'button', text: 'Добавить профиль', onclick: addProfile })));
  }
  function switchProfile(id) {
    S.activeId = id; S.statuses = lsGet(KEY.status(id), {}); saveProfiles(); renderWho(); paint();
  }
  function addProfile() {
    var id = 'p' + Date.now().toString(36);
    S.profiles.push({ id: id, name: 'Читатель ' + (S.profiles.length + 1), year: DEFAULT_YEAR });
    switchProfile(id);
  }
  function removeProfile(id) {
    var p = S.profiles.find(function (x) { return x.id === id; });
    if (!confirm('Удалить профиль «' + p.name + '» вместе с его прогрессом?')) return;
    S.profiles = S.profiles.filter(function (x) { return x.id !== id; });
    try { localStorage.removeItem(KEY.status(id)); } catch (e) {}
    clearUnlockedFor(id);
    switchProfile(S.activeId === id ? S.profiles[0].id : S.activeId);
  }
  paint();
  var theme = h('div', { class: 'seg', role: 'group', 'aria-label': 'Тема оформления' });
  function paintTheme() {
    theme.replaceChildren();
    [['light', 'Галерея'], ['dark', 'Ночной зал'], ['auto', 'Авто']].forEach(function (x) {
      theme.append(h('button', { type: 'button', 'aria-pressed': String(getTheme() === x[0]), text: x[1], onclick: function () { lsSet(KEY.theme, x[0]); applyTheme(x[0]); paintTheme(); } }));
    });
  }
  paintTheme();
  root.append(list, h('hr', { class: 'rule' }), form, h('hr', { class: 'rule' }));
  /* Внутри Хаба тема принадлежит Хабу — дублирующий выбор скрыт. */
  if (!embedded()) root.append(h('h2', { class: 'h2', text: 'Тема' }), theme, h('hr', { class: 'rule' }));
  root.append(
    h('p', { class: 'about', text: 'Пароль к ответу: год рождения + номер задачи. Например, при годе 2002 для задачи № 1 пароль 2003. Данные профилей и статусы хранятся только на этом устройстве.' }));
  return root;
}

function viewNotFound() {
  return h('div', { class: 'enter error' }, h('h2', { text: 'Такого экспоната нет' }), h('a', { class: 'btn', href: '#/', text: 'В главный зал' }));
}

/* ============ маршрутизатор ============ */
var lastRoute = '';
function render() {
  var raw = (location.hash || '#/').replace(/^#/, '');
  var parts = raw.split('?');
  var segs = parts[0].split('/').filter(Boolean);
  var q = new URLSearchParams(parts[1] || '');
  var view, tab = 'book';
  try {
    if (!segs.length) view = viewHome();
    else if (segs[0] === 'hall') { view = viewHall(decodeURIComponent(segs[1] || '')); lsSet(KEY.last, '#/' + segs.join('/')); }
    else if (segs[0] === 'task') { view = viewTask(parseInt(segs[1], 10), q.get('tab')); tab = 'tasks'; }
    else if (segs[0] === 'tasks') { view = viewTasks(q); tab = 'tasks'; }
    else if (segs[0] === 'progress') { view = viewProgress(); tab = 'progress'; }
    else if (segs[0] === 'profile') { view = viewProfile(); tab = 'profile'; }
    else view = viewNotFound();
  } catch (err) {
    console.error(err);
    view = h('div', { class: 'error' }, h('h2', { text: 'Ошибка отображения' }), h('p', { text: String(err && err.message || err) }));
  }
  var main = document.getElementById('view');
  main.replaceChildren(view);
  var key = raw.split('?')[0];
  if (key !== lastRoute) window.scrollTo(0, 0);
  lastRoute = key;
  renderTabbar(tab);
  renderWho();
}

/* ============ просмотр картинок ============ */
var lb = { open: false };
function openLightbox(src, alt) {
  var box = document.getElementById('lightbox');
  var img = document.getElementById('lb-img');
  img.src = src; img.alt = alt || '';
  document.getElementById('lb-scroll').classList.remove('zoomed');
  box.hidden = false; document.documentElement.classList.add('lb-open'); lb.open = true;
  try { history.pushState({ lb: 1 }, ''); } catch (e) {}
}
function closeLightbox(fromPop) {
  if (!lb.open) return;
  lb.open = false;
  document.getElementById('lightbox').hidden = true;
  document.documentElement.classList.remove('lb-open');
  if (!fromPop && history.state && history.state.lb) history.back();
}
function initLightbox() {
  document.addEventListener('click', function (e) {
    var z = e.target.closest && e.target.closest('.zoom');
    if (z) { e.preventDefault(); openLightbox(z.getAttribute('data-src'), z.getAttribute('data-alt')); }
  });
  document.getElementById('lb-close').addEventListener('click', function () { closeLightbox(false); });
  document.getElementById('lb-zoom').addEventListener('click', toggleZoom);
  document.getElementById('lb-img').addEventListener('click', toggleZoom);
  window.addEventListener('popstate', function () { if (lb.open) closeLightbox(true); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeLightbox(false); });
}
function toggleZoom() {
  var sc = document.getElementById('lb-scroll');
  var on = sc.classList.toggle('zoomed');
  document.getElementById('lb-zoom').textContent = on ? '−' : '+';
}

/* ============ запуск ============ */
function showError(msg) {
  var main = document.getElementById('view');
  main.replaceChildren(h('div', { class: 'error' },
    h('h2', { text: 'Не удалось открыть данные' }),
    h('p', { text: msg }),
    h('p', { text: 'Откройте приложение через веб-сервер (не двойным щелчком по index.html) и проверьте, что файл ' + DATA_URL + ' на месте.' }),
    h('button', { class: 'btn', type: 'button', text: 'Повторить', onclick: function () { location.reload(); } })));
}
function start() {
  loadProfiles();
  applyTheme(getTheme());
  var themeBtn = document.getElementById('theme-btn');
  if (themeBtn) themeBtn.addEventListener('click', cycleTheme);
  initLightbox();
  renderTabbar('book'); renderWho();
  fetch(DATA_URL, { cache: 'no-cache' })
    .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status + ' при загрузке ' + DATA_URL); return r.json(); })
    .then(function (data) {
      buildModel(data);
      if (!S.halls.length) throw new Error('В данных нет разделов');
      window.addEventListener('hashchange', render);
      if (!lsGet(KEY.welcomed, false)) {
        lsSet(KEY.welcomed, true);
        if (!location.hash || location.hash === '#/') location.hash = '#/profile';
      }
      render();
      if (window.matchMedia) {
        var mq = matchMedia('(prefers-color-scheme: dark)');
        var fn = function () { if (getTheme() === 'auto') applyTheme('auto'); };
        if (mq.addEventListener) mq.addEventListener('change', fn);
      }
    })
    .catch(function (e) { console.error(e); showError(String(e && e.message || e)); });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
