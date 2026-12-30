// Box Ctrl page. Rules live in core.js; this file draws them and handles input.
import * as c from './core.js';
import { paintLabel, paintIcon, text } from './draw.js';
import { ICONS, ICON_GROUPS, searchIcons } from './icons.js';
import { searchCatalog, CATALOG_DATE, BRANDS } from './catalog.js';
import { client, repoError, LOGO_PATH, TOOL_CTRL_PATH } from './github.js';
import { syncOnce, waiting, readRemote } from './sync.js';
import { readToolCtrl, planToolCtrl, applyToolCtrl } from './toolctrl.js';
import { suggestIcon } from './match.js';
import * as K from './linked.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const KEY = 'boxctrl.v1', SEEN = 'boxctrl.tourSeen', READ = 'boxctrl.noticesRead', AT = 'boxctrl.at', NOTICE_VERSION = '1';
const X_ICON = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const PLUS_ICON = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
const POINTER = '<svg class="ic solid" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l10 7-10 7Z"/></svg>';
const SEARCH_ICON = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.500" cy="10.500" r="6"/><path d="M15 15l5 5"/></svg>';
const iconSvg = (key) => { const i = ICONS[key]; return i ? `<svg class="lic" viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="${i.f}"/></svg>` : '<svg class="lic none" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14"/></svg>'; };

const start = () => ({
  ...c.startSizes(), sizesRev: 0, custom: { W: 120, H: 25 }, owner: '', qr: true, prefix: 'BOX-', startNo: 1, extraCols: [], groups: c.startGroups(), groupsRev: c.GROUPS_REV, boxes: c.exampleBoxes(), inputs: { ...c.DEFAULTS }, route: 'liene', paper: 'letter', sel: 0,
  markTab: 'up', logo: null, textMark: { text: '', frame: 'none' }, iconMark: '',
});
const S = { ...start(), examples: true, skip: new Set(), several: null, form: null, picking: null, showAll: new Set(), sizeUndo: null, sevUndo: null, sizeNote: '', panel: null, plan: null, fileNote: '', groupNote: '', logoNote: '', pending: null, pendingList: null, stored: true, saving: false, tour: null, tourSeen: false, catBrand: 'All' };
const bad = {};

// The one mark in use, from the tab that's selected (BX-R40)
function mark() {
  if (S.markTab === 'up') return S.logo || { kind: 'none' };
  if (S.markTab === 'text') return S.textMark.text ? { kind: 'text', ...S.textMark } : { kind: 'none' };
  if (S.markTab === 'icon') return S.iconMark ? { kind: 'icon', icon: S.iconMark } : { kind: 'none' };
  return { kind: 'none' };
}
const listOf = () => { if (c.sizesInUse(S)) S.sizesRev = 1; return { ...S, mark: mark(), ...(S.own && !S.tour ? S.own : {}) }; }; // S.own: your own list, while Tool Ctrl's shows
const SIZE_KEYS = (o) => ({ sizes: o.sizes, sizeFor: o.sizeFor, custom: o.custom, sizesRev: Math.max(S.sizesRev, o.sizesRev || 0) });

// ---------- storage (BX-R93). The tutorial never saves (BX-R122) ----------
function save() {
  if (S.tour) return;
  c.withKeys(S.boxes);
  later(); // BX-R149: changes go to GitHub a few seconds after the last edit
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...c.writeList(listOf()), examples: S.examples, ui: { markTab: S.markTab, logo: S.logo, textMark: S.textMark, iconMark: S.iconMark } }));
    S.stored = true;
  } catch { S.stored = false; }
}
function applyMark(m) {
  S.markTab = m.kind === 'img' ? 'up' : m.kind === 'text' ? 'text' : m.kind === 'icon' ? 'icon' : 'none';
  S.logo = m.kind === 'img' ? m : null;
  if (m.kind === 'text') S.textMark = { text: m.text, frame: m.frame };
  if (m.kind === 'icon') S.iconMark = m.icon;
}
function restore() {
  try {
    S.tourSeen = localStorage.getItem(SEEN) === '1';
    const t = localStorage.getItem(KEY);
    if (!t) { localStorage.setItem(KEY + '.probe', '1'); localStorage.removeItem(KEY + '.probe'); return; }
    const o = JSON.parse(t), r = c.readList(o), added = r.groupsAdded; delete r.groupsAdded;
    Object.assign(S, r, { examples: !!o.examples, groupNote: groupsAddedNote(added), sizeNote: sizesLostNote(r.sizesLost) });
    applyMark(r.mark);
    if (o.ui) {
      if (['up', 'text', 'icon', 'none'].includes(o.ui.markTab)) S.markTab = o.ui.markTab;
      const lg = c.readList({ boxes: [], mark: o.ui.logo }).mark; S.logo = lg.kind === 'img' ? lg : null;
      const tm = c.readList({ boxes: [], mark: { kind: 'text', ...o.ui.textMark } }).mark; S.textMark = { text: tm.text || '', frame: tm.frame || 'none' };
      S.iconMark = ICONS[o.ui.iconMark] ? o.ui.iconMark : '';
    }
    if (!S.boxes.length) S.boxes = [c.blankBox(c.nextId([], S.prefix))];
  } catch { S.stored = false; }
}
// BX-R179: said once, where the list was updated
function groupsAddedNote(a) { return a && a.length ? `${a.join(' and ')} ${a.length === 1 ? 'is a new group' : 'are new groups'} in Manage groups. No box changed group. Remove ${a.length === 1 ? 'it' : 'either'} if you don't want it.` : ''; }
// BX-E30
function sizesLostNote(n) { return n ? `${n} label${n === 1 ? ' was' : 's were'} at a size this browser couldn't read, so ${n === 1 ? 'it takes' : 'they take'} the size for ${n === 1 ? 'its' : 'their'} type.` : ''; }
const groupOf = (id) => S.groups.find((g) => g.id === id) || S.groups.find((g) => g.id === c.OTHER);
function changed() { S.examples = false; if (S.own && !S.tour) K.later(); S.fileNote = ''; S.groupNote = ''; S.sizeNote = ''; S.undoIds = null; S.tcUndo = null; S.sizeUndo = null; S.sevUndo = null; save(); refresh(); }

// ---------- text and images ----------
const mctx = document.createElement('canvas').getContext('2d');
const measure = (t, w) => { mctx.font = `${w} 100px Inter`; return mctx.measureText(t).width / 100; };
const images = new Map();
function image(src) {
  if (images.has(src)) return images.get(src);
  const i = new Image(); i.onload = () => refresh(true); i.src = src; images.set(src, i); return i;
}

// The label itself is drawn by draw.js, which Tool Ctrl has too
const drawLabel = (ctx, box, ox, oy, k, z = c.labelSize(S, box)) => paintLabel(ctx, box, ox, oy, k, { z, B: S.inputs.B, mark: mark(), owner: S.owner, qr: S.qr !== false, group: groupOf(box.groupId), measure, image });
const drawIcon = paintIcon;

function drawPreview(canvas, width, cut, z = c.labelSize(S, S.boxes[S.sel])) {
  const has = c.measured(z), W = has ? z.w : 80, H = has ? z.h : 52, dpr = window.devicePixelRatio || 1, cssW = Math.max(200, width), k = cssW * dpr / W;
  canvas.width = Math.round(W * k); canvas.height = Math.round(H * k); canvas.style.aspectRatio = `${W} / ${H}`;
  const ctx = canvas.getContext('2d');
  if (!has) { // BX-R182: nothing to draw until it has a width and a height
    const st = getComputedStyle(document.body), p = (n) => st.getPropertyValue(n);
    ctx.strokeStyle = p('--strong'); ctx.lineWidth = dpr; ctx.setLineDash([6 * dpr, 5 * dpr]); ctx.strokeRect(dpr, dpr, canvas.width - 2 * dpr, canvas.height - 2 * dpr);
    ctx.textAlign = 'center'; ctx.fillStyle = p('--soft'); ctx.font = `500 ${Math.round(5.200 * k)}px Inter`; ctx.fillText(`${z.name}: not measured`, canvas.width / 2, canvas.height / 2, canvas.width * .9); return;
  }
  const l = drawLabel(ctx, S.boxes[S.sel] || c.blankBox(''), 0, 0, k, z);
  if (cut) {
    const st = getComputedStyle(document.body);
    ctx.save(); ctx.strokeStyle = st.getPropertyValue('--accent'); ctx.lineWidth = 2 * dpr;
    ctx.strokeRect(l.foot.x * k, l.foot.y * k, l.foot.w * k, l.foot.h * k);
    ctx.setLineDash([W / 120 * k, W / 170 * k]); ctx.strokeStyle = st.getPropertyValue('--soft'); ctx.lineWidth = 1 * dpr;
    ctx.strokeRect(.5, .5, W * k - 1, H * k - 1); ctx.restore();
  }
}

function placeLabels(ctx, labels, cap, W, H, G, originX, originY, cell, k) {
  labels.forEach((b, i) => {
    const q = i % cap.cols, r = Math.floor(i / cap.cols), x = originX + q * (cap.w + G), y = originY + r * (cap.h + G);
    ctx.save(); ctx.translate((x + cap.w / 2) * k, (y + cap.h / 2) * k);
    if (cap.rot) ctx.rotate(-Math.PI / 2);
    cell(b, -W / 2 * k, -H / 2 * k); ctx.restore();
  });
}

function drawSheet(canvas, labels, { cap, size }, k) {
  const W = size.w, H = size.h, G = S.inputs.G, o = c.gridOrigin(c.SHEET.W, c.SHEET.H, cap, G), ctx = canvas.getContext('2d');
  canvas.width = Math.round(c.SHEET.W * k); canvas.height = Math.round(c.SHEET.H * k);
  placeLabels(ctx, labels, cap, W, H, G, o.x, o.y, (b, x, y) => drawLabel(ctx, b, x, y, k), k);
}

function drawOfficePage(canvas, labels, { cap, size }, k) {
  const cw = size.w, ch = size.h, P = c.PAPER[S.paper], G = c.OFFICE.gutter, o = c.gridOrigin(P.W, P.H, cap, G), ctx = canvas.getContext('2d');
  canvas.width = Math.round(P.W * k); canvas.height = Math.round(P.H * k);
  ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  placeLabels(ctx, labels, { ...cap }, cw, ch, G, o.x, o.y, (b, x, y) => { ctx.fillStyle = '#FFFFFF'; ctx.fillRect(x, y, cw * k, ch * k); drawLabel(ctx, b, x, y, k); }, k);
  // Crop marks stop short of the label (BX-R83), then the scale check (BX-R84)
  ctx.strokeStyle = '#0C0B09'; ctx.lineWidth = Math.max(0.25 * k, 1); ctx.beginPath();
  const t = 2.5, g = 0.4, line = (a, b, d, e) => { ctx.moveTo(a * k, b * k); ctx.lineTo(d * k, e * k); };
  labels.forEach((_, i) => {
    const x = o.x + (i % cap.cols) * (cap.w + G), y = o.y + Math.floor(i / cap.cols) * (cap.h + G), xs = [x, x + cap.w], ys = [y, y + cap.h];
    xs.forEach((a, ai) => ys.forEach((b, bi) => {
      const sx = ai ? 1 : -1, sy = bi ? 1 : -1;
      line(a + sx * g, b, a + sx * (t + g), b); line(a, b + sy * g, a, b + sy * (t + g));
    }));
  });
  const yb = P.H - 3.5, x0 = (P.W - 50) / 2; line(x0, yb, x0 + 50, yb); line(x0, yb - 1, x0, yb + 1); line(x0 + 50, yb - 1, x0 + 50, yb + 1); ctx.stroke();
  text(ctx, 'This line should measure 50 mm.', (x0 + 52) * k, (yb + 0.8) * k, 2.2 * k, 400, '#0C0B09');
}

// ---------- status ----------
function strip(kind, title, words, ...actions) {
  const d = el('div', `health ${kind}`); d.setAttribute('role', kind === 'bad' ? 'alert' : 'status');
  d.append(el('b', '', title), el('span', '', words));
  actions.forEach((a) => d.append(button('key', a.label, a.run)));
  return d;
}
function state(id, words, tone) { const e = $(id); e.textContent = words; e.className = `tier-s ${tone}`; }
function led(id, tone) { $(id).className = `led${tone ? ` on-${tone}` : ''}`; }
function button(cls, words, run, html) {
  const b = el('button', cls, html ? null : words); b.type = 'button'; if (html) b.innerHTML = html + words; b.onclick = run; return b;
}

// ---------- the list (BX-R30 to BX-R38, BX-U06) ----------
function select(i) {
  if (S.sel === i || !S.boxes[i]) return;
  const held = rowTop(i); // on a phone the label before it closes, so hold this one still
  S.sel = i;
  rows().forEach((r, j) => { r.classList.toggle('sel', j === i); r.querySelector('.pick').setAttribute('aria-current', String(j === i)); r.querySelector('.line').setAttribute('aria-expanded', String(j === i)); });
  if (held != null) $('boxes').scrollTop += rowTop(i) - held;
  if (isPicker() && S.plan?.index != null && S.plan.index !== i) { S.plan.index = i; renderPanel(); } // an open picker follows the label
  remember(); refresh();
}
// Only the list scrolls, and nothing sends it back to the top (BX-R206, BX-R210)
const rows = () => [...$('boxes').children];
const rowTop = (i) => { const p = $('boxes'), r = p.children[i]; return r && p.clientHeight ? r.offsetTop - p.scrollTop : null; };
let place = null; // the label that holds its spot, and how far it sits from the top of the list
function holdPlace() {
  const p = $('boxes'), all = rows(); if (!all.length || !p.clientHeight) return place;
  const inView = (r) => r && r.offsetTop + r.offsetHeight > p.scrollTop && r.offsetTop < p.scrollTop + p.clientHeight;
  let i = all.findIndex((r) => r.classList.contains('sel')); if (!inView(all[i])) i = all.findIndex(inView);
  const r = all[i]; return (place = r ? { k: r.dataset.k, i, top: r.offsetTop - p.scrollTop } : null);
}
function toPlace(at = place) {
  if (!at) return;
  const p = $('boxes'), all = rows(), r = all.find((x) => x.dataset.k === at.k) || all[Math.min(at.i, all.length - 1)];
  if (r) p.scrollTop = r.offsetTop - at.top;
}
function showRow(i = S.sel, how = 'nearest') {
  const p = $('boxes'), r = p.children[i]; if (!r || !p.clientHeight) return;
  const top = r.offsetTop, end = top + r.offsetHeight;
  if (how === 'center') p.scrollTop = top - (p.clientHeight - r.offsetHeight) / 2;
  else if (top < p.scrollTop || r.offsetHeight > p.clientHeight) p.scrollTop = top;
  else if (end > p.scrollTop + p.clientHeight) p.scrollTop = end - p.clientHeight;
}
function focusRow(i, what) {
  const r = $('boxes').children[i]; if (!r) return;
  [...r.querySelectorAll(`[data-f="${what}"]`)].find((e) => e.offsetParent)?.focus({ preventScroll: true });
}
// Reopening goes back to the label you were on, in this browser only (BX-R212)
function remember() { if (S.tour) return; const b = S.boxes[S.sel]; try { if (b?.k) localStorage.setItem(AT, JSON.stringify({ k: b.k, id: b.id, i: S.sel })); } catch { /* storage unavailable */ } }
function recall() { try { const at = JSON.parse(localStorage.getItem(AT)); if (at) S.sel = c.followLabel(S.boxes, at, at.i | 0); } catch { /* storage unavailable */ } }
// Another list takes this one's place, and the label you're on stays selected
function swapBoxes(next) { const was = S.boxes[S.sel], i = S.sel; S.boxes = next; S.sel = c.followLabel(next, was, i); }
// The list gets the window's height, less the buttons and headings around it (BX-R207)
function fitList() {
  const t = $('area2'), l = $('listrows'), around = t.offsetHeight - l.offsetHeight;
  l.style.setProperty('--around', `${around}px`);
}
function groupSelect(value, onchange, label) {
  const wrap = el('span', 'tm gp'), sw = el('i', 'sw'), sel = el('select');
  sel.setAttribute('aria-label', label); sel.dataset.f = 'group';
  const paint = () => { sw.style.background = groupOf(sel.value).color; };
  S.groups.forEach((g) => { const o = el('option', '', g.name); o.value = g.id; sel.append(o); });
  sel.value = value; paint();
  sel.onchange = () => { paint(); onchange(sel.value); };
  wrap.append(sw, sel);
  return wrap;
}
function field(obj, key, max, hint, cls, n) {
  const f = el('input', `in ${cls}`); f.dataset.f = key; f.value = obj[key]; f.maxLength = max; f.placeholder = hint; f.setAttribute('aria-label', `Box ${n} ${hint}`);
  f.oninput = () => {
    const pos = f.selectionStart, before = f.value.slice(0, pos), after = f.value.slice(pos), nb = c.fixSymbols(before), na = c.fixSymbols(after);
    if (nb + na !== f.value) { f.value = (nb + na).slice(0, max); f.setSelectionRange(nb.length, nb.length); }
    obj[key] = f.value; if (['name', 'kind', 'c1', 'c2'].includes(key) && guess(obj)) paintIconKey(f.closest('.rowwrap'), obj);
    changed(); if (key === 'id' || key === 'name') paintLine(f.closest('.rowwrap'), obj);
  };
  return f;
}
// IC-1 to IC-14: a blank or Suggested icon follows the words; one you picked never changes by itself
const iconMark = (b) => b.iconBy || (b.icon ? 'picked' : '');
const parents = () => new Set(S.boxes.map((b) => String(b.name || '').toUpperCase()).filter(Boolean));
function guess(b) {
  if (iconMark(b) === 'picked' || !String(b.name).trim()) return false;
  const r = suggestIcon(b, { group: groupOf(b.groupId)?.name, parents: parents() }), was = b.icon;
  b.icon = r.icon || ''; if (b.icon) b.iconBy = 'suggested'; else delete b.iconBy;
  return b.icon !== was;
}
const setIcon = (b, icon) => { b.icon = icon; b.iconBy = 'picked'; };
function paintIconKey(row, b) { const e = row?.querySelector('[data-f="icon"]'); if (!e) return; e.innerHTML = iconSvg(b.icon); e.classList.toggle('sug', iconMark(b) === 'suggested'); e.title = `${ICONS[b.icon]?.name || 'No icon'}${iconMark(b) === 'suggested' ? ', suggested' : ''}`; }
// BX-U26: the label's size, muted while it's automatic
function rowSize(b, i, n) {
  const e = button('tm sizeb', '', () => { select(i); openPanel('size', { index: i }); }); e.dataset.f = 'size'; e.dataset.n = n; paintSize(e, b); return e;
}
function paintSize(e, b) {
  if (!e) return;
  const own = c.ownSize(S, b), z = c.labelSize(S, b), d = c.dims(z), words = !c.measured(z) ? d : own ? d : `Auto · ${d}`;
  if (e.dataset.w === words + !!own) return;
  e.dataset.w = words + !!own; e.classList.toggle('auto', !own); e.replaceChildren(el('span', c.measured(z) ? '' : 'wait', words), el('i', 'car'));
  e.title = z.name; e.setAttribute('aria-label', `Label size for box ${e.dataset.n}: ${own ? '' : 'automatic, '}${z.name}, ${d}`);
}
// The closed row on a phone: ID, name and quantity (BX-R213)
function paintLine(row, b) {
  const l = row?.querySelector('.line'); if (!l) return;
  l.replaceChildren(el('span', 'mono', b.id || 'No ID'), el('b', '', b.name || 'No name'), el('span', 'small', c.dims(c.labelSize(S, b))), el('span', 'mono', String(b.qty)));
}
function buildList() {
  if (!S.boxes.length) S.boxes.push(c.blankBox(c.nextId([], S.prefix)));
  c.withKeys(S.boxes);
  S.sel = Math.min(S.sel, S.boxes.length - 1);
  const list = $('boxes'), at = holdPlace(), on = list.contains(document.activeElement) ? document.activeElement : null;
  const back = on?.dataset.f ? { k: on.closest('.rowwrap')?.dataset.k, f: on.dataset.f, a: on.selectionStart, b: on.selectionEnd } : null;
  list.textContent = '';
  S.boxes.forEach((b, i) => {
    const n = i + 1, row = el('div', `rowwrap${i === S.sel ? ' sel' : ''}`), pick = el('button', 'pick'), line = el('button', 'line'), rowc = el('div', 'rowc'), one = el('div', 'row1'), two = el('div', 'row2'), notes = el('div', 'strips');
    row.dataset.k = b.k;
    pick.type = 'button'; pick.dataset.f = 'pick'; pick.innerHTML = POINTER; pick.setAttribute('aria-current', String(i === S.sel)); pick.setAttribute('aria-label', `Preview box ${n}`); pick.onclick = () => select(i);
    line.type = 'button'; line.dataset.f = 'line'; line.setAttribute('aria-expanded', String(i === S.sel)); line.onclick = () => select(i);
    const tool = button('key sq', '', () => { select(i); openPanel('tools', { index: i }); }, SEARCH_ICON); tool.dataset.f = 'tool'; tool.setAttribute('aria-label', `Choose a standard tool for box ${n}`); tool.title = 'Choose a standard tool';
    const ic = el('button', 'key sq'); ic.type = 'button'; ic.dataset.f = 'icon'; ic.innerHTML = iconSvg(b.icon); ic.classList.toggle('sug', iconMark(b) === 'suggested'); ic.title = `${ICONS[b.icon]?.name || 'No icon'}${iconMark(b) === 'suggested' ? ', suggested' : ''}`; ic.setAttribute('aria-label', `Icon for box ${n}: ${ic.title}`);
    ic.onclick = () => { select(i); openPanel('icons', { target: 'box', index: i }); };
    const q = el('input', 'in m'); q.dataset.f = 'qty'; q.value = b.qty; q.type = 'number'; q.min = 0; q.max = 99; q.setAttribute('aria-label', `How many of box ${n}`);
    q.oninput = () => { b.qty = c.clampQty(q.value); paintLine(row, b); changed(); };
    const x = el('button', 'key sq'); x.type = 'button'; x.innerHTML = X_ICON; x.setAttribute('aria-label', `Remove box ${n}`);
    x.onclick = (e) => { e.stopPropagation(); removeBox(i); };
    one.append(groupSelect(b.groupId, (v) => { b.groupId = v; changed(); }, `Box ${n} group`), tool, ic, field(b, 'id', c.LIMITS.id, 'ID', 'm', n), field(b, 'name', c.LIMITS.name, 'Name', 'nm', n), q, x);
    two.append(field(b, 'kind', c.LIMITS.kind, 'Kind', '', n), field(b, 'c1', c.LIMITS.c, 'Contents line 1', '', n), field(b, 'c2', c.LIMITS.c, 'Contents line 2', '', n), rowSize(b, i, n));
    rowc.append(one, two, notes); row.append(pick, line, rowc); paintLine(row, b);
    row.addEventListener('focusin', () => select(i)); row.addEventListener('click', () => select(i));
    list.append(row);
  });
  toPlace(at);
  if (!back) return;
  const i = S.boxes.findIndex((b) => b.k === back.k); if (i < 0) return;
  focusRow(i, back.f);
  if (back.a != null) try { document.activeElement.setSelectionRange(back.a, back.b); } catch { /* not a text field */ }
}
// The next label takes the removed one's place, and is selected (BX-R210)
function removeBox(i) {
  const p = $('boxes'), y = p.scrollTop;
  if (isPicker()) { S.panel = null; S.plan = null; renderPanel(); }
  S.boxes.splice(i, 1); S.sel = Math.min(i, Math.max(0, S.boxes.length - 1));
  buildList(); p.scrollTop = y; showRow(); changed(); remember();
  focusRow(S.sel, 'pick'); if (!p.contains(document.activeElement)) focusRow(S.sel, 'line');
}

// One line per box that needs attention (BX-S04, BX-R33, BX-R37)
function boxNotes() {
  if (S.own && !S.tour) return linkNotes();
  const m = mark(), dup = c.duplicateIds(S.boxes), left = new Map(), at = holdPlace(); let flagged = 0;
  const all = rows();
  S.boxes.forEach((b, i) => {
    const notes = all[i]?.querySelector('.strips'); if (!notes) return;
    notes.textContent = ''; paintSize(all[i].querySelector('.sizeb'), b);
    const z = c.labelSize(S, b), id = b.id || `Box ${i + 1}`, l = c.measured(z) ? c.layout(b, z.w, z.h, S.inputs.B, measure, m.kind !== 'none', S.owner, S.qr !== false) : { dropped: [], small: [] };
    if (l.dropped.length) { const x = left.get(z.id) || { z, n: 0, dropped: new Set(), types: new Set() }; x.n++; l.dropped.forEach((d) => x.dropped.add(d)); x.types.add(c.ownSize(S, b) ? z.name : c.TYPES.find((t) => t.id === c.labelType(b.id)).name); left.set(z.id, x); }
    if (!String(b.name).trim()) notes.append(el('span', 'small', 'No name, so this box makes no label.'));
    if (l.small.length && b.name) { flagged++; notes.append(strip('warn', 'Text too small', `${id}: the ${l.small[0]} is small at this label size. Shorten it.`)); }
    if (dup.has(String(b.id).trim().toUpperCase())) { flagged++; notes.append(strip('warn', 'ID used twice', `${id} is on more than one box. Give one a new ID.`)); }
    all[i].classList.toggle('flag', notes.childElementCount > 0);
  });
  toPlace(at); // a note that comes or goes above doesn't move the label you're on
  return { flagged, left: [...left.values()] };
}

// The same checks on the labels that are on, when they come from Tool Ctrl
function linkNotes() {
  const m = mark(), left = new Map();
  S.boxes.forEach((b) => {
    if (!b.qty) return; const z = c.labelSize(S, b); if (!c.measured(z)) return;
    const l = c.layout(b, z.w, z.h, S.inputs.B, measure, m.kind !== 'none', S.owner, S.qr !== false); if (!l.dropped.length) return;
    const x = left.get(z.id) || { z, n: 0, dropped: new Set(), types: new Set() }; x.n++; l.dropped.forEach((d) => x.dropped.add(d)); x.types.add(c.TYPES.find((t) => t.id === c.labelType(b.id)).name); left.set(z.id, x);
  });
  return { flagged: 0, left: [...left.values()] };
}

// ---------- panels: one open at a time, and its action is the one filled action (BX-U09) ----------
// Pickers open beside the list, or in its place on a narrow screen. The rest open over the list (BX-R208, BX-R209).
const isPicker = () => ['icons', 'tools', 'size'].includes(S.panel);
const touch = matchMedia('(pointer:coarse)');
let cameFrom = null, shownPanel = null;
function openPanel(name, data) {
  if (!S.panel) { const on = document.activeElement; cameFrom = $('boxes').contains(on) ? null : on; }
  S.panel = name; S.plan = data || null; renderPanel(); refresh();
  if (name === 'icons' && data?.target === 'mark') return $('panel1').querySelector('input').focus();
  $('listrows').scrollIntoView({ block: 'nearest' });
  // On touch, the panel itself takes the focus, so the on-screen keyboard doesn't cover it
  if (isPicker()) { const p = $('side'); p.tabIndex = -1; (touch.matches ? p : p.querySelector('input') || p.querySelector('[aria-pressed="true"]') || p).focus({ preventScroll: true }); }
}
// Closing goes back to the label and the button it was opened from
function closePanel() {
  const { panel, plan } = S; S.panel = null; S.plan = null; renderPanel(); refresh(); goBack(panel, plan);
}
function goBack(panel, plan) {
  if (plan && plan.index != null) focusRow(plan.index, { icons: 'icon', tools: 'tool', size: 'size' }[panel]);
  else if (cameFrom?.isConnected) (cameFrom.offsetParent ? cameFrom : $('rest').contains(cameFrom) ? $('more') : document.body).focus({ preventScroll: true });
  cameFrom = null;
}
function renderPanel() {
  const inArea1 = S.panel === 'icons' && S.plan?.target === 'mark', p = $(inArea1 ? 'panel1' : isPicker() ? 'side' : 'panel');
  const same = shownPanel === S.panel && !p.hidden, y = p.scrollTop; shownPanel = S.panel;
  holdPlace();
  ['panel1', 'panel', 'side'].map($).filter((o) => o !== p).forEach((o) => { o.textContent = ''; o.hidden = true; o.className = ''; });
  p.textContent = ''; p.hidden = !S.panel; p.className = S.panel ? 'panel' : ''; p.removeAttribute('role');
  $('listrows').classList.toggle('picking', !$('side').hidden); $('listrows').classList.toggle('covered', !$('panel').hidden);
  toPlace();
  drawPanel(p);
  if (same) p.scrollTop = y;
}
function drawPanel(p) {
  if (S.panel === 'groups') groupsPanel(p);
  if (S.panel === 'icons') iconsPanel(p);
  if (S.panel === 'tools') toolsPanel(p);
  if (S.panel === 'size') sizePanel(p);
  if (S.panel === 'list') listPanel(p);
  if (S.panel === 'sheet') sheetPanel(p);
  if (S.panel === 'connect') connectPanel(p);
  if (S.panel === 'choice') choicePanel(p);
  if (S.panel === 'conflict') conflictPanel(p);
  if (S.panel === 'tc') toolCtrlPanel(p);
  if (S.panel === 'link') K.panel(p, el, button, strip);
}

function groupsPanel(p) {
  p.setAttribute('aria-label', 'Groups');
  p.append(el('h3', '', 'Groups'));
  const counts = (id) => S.boxes.filter((b) => b.groupId === id).length, msg = el('div', 'strips');
  S.groups.forEach((g) => {
    const row = el('div', 'tt'), name = el('input', 'in'), sws = el('div', 'sws'), n = counts(g.id);
    name.value = g.name; name.maxLength = c.LIMITS.group; name.setAttribute('aria-label', 'Group name');
    name.onchange = () => {
      const e = c.groupNameError(S.groups, name.value, g.id);
      msg.textContent = ''; if (e) { msg.append(strip('bad', 'Group name', e)); name.value = g.name; return; }
      g.name = name.value.trim(); buildList(); changed();
    };
    sws.setAttribute('role', 'group'); sws.setAttribute('aria-label', 'Band colour');
    c.PALETTE.forEach((k) => {
      const b = el('button', 'swb'), s = el('span'); b.type = 'button'; s.style.background = k.hex; b.append(s);
      b.title = k.name; b.setAttribute('aria-label', k.name); b.setAttribute('aria-pressed', String(k.hex.toUpperCase() === g.color.toUpperCase()));
      b.onclick = () => { g.color = k.hex; renderPanel(); buildList(); changed(); };
      sws.append(b);
    });
    const custom = !c.PALETTE.some((k) => k.hex.toUpperCase() === g.color.toUpperCase());
    const lab = el('label', `swc${custom ? ' on' : ''}`), chip = el('span'); lab.title = 'Custom colour'; lab.innerHTML = PLUS_ICON;
    const inp = el('input'); inp.type = 'color'; inp.value = g.color; inp.setAttribute('aria-label', `Custom colour for ${g.name}`);
    const showCustom = () => { lab.querySelector('svg')?.remove(); lab.classList.add('on'); chip.style.background = g.color; if (!chip.isConnected) lab.prepend(chip); };
    if (custom) showCustom();
    // input fires while the picker is open, so the list and label follow it. Rebuilding the panel here would close the picker.
    inp.oninput = () => {
      g.color = inp.value.toUpperCase(); sws.querySelectorAll('.swb').forEach((b) => b.setAttribute('aria-pressed', 'false')); showCustom();
      buildList(); changed();
    };
    inp.onchange = () => { g.color = inp.value.toUpperCase(); renderPanel(); buildList(); changed(); };
    lab.append(inp); sws.append(lab);
    // Band text is automatic, unless a group sets its own (BX-R23)
    const tc = el('label', 'textcol'), ti = el('input'); ti.type = 'color'; ti.value = c.bandText(g); ti.setAttribute('aria-label', `Band text colour for ${g.name}`);
    ti.onchange = () => { g.text = ti.value.toUpperCase(); renderPanel(); changed(); };
    tc.append('Text', ti); sws.append(tc);
    if (g.text) sws.append(button('key', 'Auto', () => { delete g.text; renderPanel(); changed(); }));
    row.append(name, sws, el('span', 'small mono count', `${n} box${n === 1 ? '' : 'es'}`));
    if (g.id !== c.OTHER) {
      const x = el('button', 'key sq'); x.type = 'button'; x.innerHTML = X_ICON; x.setAttribute('aria-label', `Remove ${g.name}`);
      x.onclick = () => {
        const moved = c.removeGroup(S, g.id); renderPanel(); buildList(); changed();
        $('panel').querySelector('.strips').append(strip('ok', 'Group removed', `${moved} box${moved === 1 ? '' : 'es'} moved to Other.`));
      };
      row.append(x);
    } else row.append(el('span'));
    p.append(row);
    if (g.text && c.contrast(g.color, g.text) < 4.5) p.append(strip('warn', 'Low contrast', `${g.name} text may be hard to read on this band. Use Auto, or print one label to check.`));
  });
  const note = el('p', 'small', 'Band text picks black or white for you. Custom colours can shift in print. Print one label to check.'), tools = el('div', 'tools');
  tools.append(button('key', 'Add group', () => {
    let n = 1; while (S.groups.some((g) => g.name === `Group ${n}`)) n++;
    S.groups.splice(S.groups.length - 1, 0, { id: c.slug(), name: `Group ${n}`, color: c.nextColour(S.groups) });
    renderPanel(); buildList(); changed();
  }, PLUS_ICON), el('span', 'sp'), button('key', 'Close', closePanel));
  p.append(msg, note, tools);
}

function iconsPanel(p) {
  const t = S.plan, box = t.target === 'box' ? S.boxes[t.index] : null, current = box ? box.icon : S.iconMark;
  p.setAttribute('aria-label', 'Icon library');
  p.append(el('h3', '', box ? `Choose an icon for ${box.id || `box ${t.index + 1}`}` : 'Choose an icon for your mark'));
  const q = el('input', 'in'); q.placeholder = 'Search icons, such as biscuit or sander'; q.setAttribute('aria-label', 'Search icons');
  const out = el('div', 'icons');
  const pick = (key) => { if (box) setIcon(box, key); else S.iconMark = key; const { panel, plan } = S; S.panel = null; S.plan = null; renderPanel(); buildList(); changed(); goBack(panel, plan); };
  const cell = (key, label) => { const b = el('button', 'icb'); b.type = 'button'; b.innerHTML = iconSvg(key); b.append(el('span', '', label)); b.setAttribute('aria-pressed', String(key === current)); b.onclick = () => pick(key); return b; };
  const draw = () => {
    out.textContent = '';
    if (q.value.trim()) {
      const hits = searchIcons(q.value), g = el('div', 'icongrid'); hits.forEach((i) => g.append(cell(i.key, i.name)));
      out.append(hits.length ? g : el('p', 'small note', 'No icons match. Try a plainer word, such as saw.'));
      return;
    }
    ICON_GROUPS.forEach((g) => { const grid = el('div', 'icongrid'); g.keys.forEach((k) => grid.append(cell(k, ICONS[k].name))); out.append(el('span', 'micro', g.group), grid); });
  };
  q.oninput = draw; draw();
  if (box) { // the closest matches come first, so a blank is one tap away
    const offers = suggestIcon(box, { group: groupOf(box.groupId)?.name, parents: parents() }).offers || [];
    if (iconMark(box) === 'suggested') p.append(strip('ok', 'Suggested', `${ICONS[box.icon]?.name} was matched from the words on this label.`, { label: 'Keep', run: () => pick(box.icon) }));
    if (offers.length) { const g = el('div', 'icongrid'); offers.forEach((k) => g.append(cell(k, ICONS[k].name))); p.append(el('span', 'micro', 'Closest matches'), g); }
  }
  const tools = el('div', 'tools'), none = button('key', 'No icon', () => pick('')); none.setAttribute('aria-pressed', String(!current));
  tools.append(none, el('span', 'sp'), button('key', 'Close', closePanel));
  p.append(q, out, tools);
}

function toolsPanel(p) {
  const adding = !!S.plan.add, i = S.plan.index, box = adding ? null : S.boxes[i];
  p.setAttribute('aria-label', 'Standard tools from manufacturers');
  p.append(el('h3', '', adding ? 'Standard tools from manufacturers' : `Choose a standard tool for ${box.id || `box ${i + 1}`}`), el('p', 'small', adding ? `Already loaded. Pick a maker, then pick your tools. Each one adds a box in that maker's group.` : `Already loaded. Pick a maker, then your tool.`));
  const tabs = el('div', 'segc wrap'); tabs.setAttribute('role', 'group'); tabs.setAttribute('aria-label', 'Brand');
  ['All', ...BRANDS].forEach((b) => {
    const t = el('button', '', b); t.type = 'button'; t.setAttribute('aria-pressed', String(b === S.catBrand));
    t.onclick = () => { S.catBrand = b; tabs.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === t))); draw(); };
    tabs.append(t);
  });
  const q = el('input', 'in'); q.placeholder = 'Search by brand, name or kind'; q.setAttribute('aria-label', 'Search tools');
  const out = el('div', 'tlist'), msg = el('div', 'strips');
  const fill = (b, e) => {
    Object.assign(b, { name: e.name, kind: e.kind, c1: e.c1, c2: e.c2, icon: e.icon, groupId: c.groupForEntry(S.groups, e) }); delete b.iconBy;
  };
  const apply = (e) => { const { panel, plan } = S; fill(box, e); S.panel = null; S.plan = null; renderPanel(); buildList(); changed(); goBack(panel, plan); };
  const addOne = (e) => {
    if (S.boxes.length >= c.MAX_BOXES && !S.examples) { msg.textContent = ''; msg.append(strip('bad', 'Too many boxes', `The list holds up to ${c.MAX_BOXES}.`)); return; }
    if (S.examples) S.boxes = [];
    const b = c.blankBox(c.nextId(S.boxes, S.prefix, S.startNo), 'other', e.icon); fill(b, e);
    S.boxes.push(b); S.sel = S.boxes.length - 1; buildList(); showRow(); changed(); remember();
    msg.textContent = ''; msg.append(strip('ok', 'Added', `${b.name} is ${b.id}. Pick another, or press Close.`));
  };
  const choose = (e) => {
    if (adding) return addOne(e);
    if (!(box.name || box.kind || box.c1 || box.c2)) return apply(e);
    msg.textContent = '';
    msg.append(strip('warn', 'Replace this box?', `${box.name || box.id} already has text. ${e.name} would replace it.`, { label: 'Replace', run: () => apply(e) }, { label: 'Keep mine', run: () => { msg.textContent = ''; } }));
  };
  const draw = () => {
    out.textContent = '';
    const hits = searchCatalog(q.value, S.catBrand);
    hits.forEach((e) => { const b = el('button', 'tl'); b.type = 'button'; b.innerHTML = iconSvg(e.icon); const s = el('span'); s.append(el('b', '', e.name)); b.append(s, el('em', '', `${e.brand} · ${e.kind}`)); b.onclick = () => choose(e); out.append(b); });
    if (!hits.length) out.append(el('p', 'small note', 'No tools match. Type your own in the box row.'));
  };
  q.oninput = draw; draw();
  const small = el('p', 'small', 'Tool names belong to their makers. Check the name against your tool. '); small.append(el('span', 'mono', `Catalog ${CATALOG_DATE}`));
  const tools = el('div', 'tools'); if (!adding) tools.append(button('key', 'Type my own', closePanel)); tools.append(el('span', 'sp'), button('key', 'Close', closePanel));
  p.append(tabs, q, msg, out, small, tools);
}

function listPanel(p) {
  const r = S.plan, n = r.boxes.length;
  p.setAttribute('role', 'alertdialog'); p.setAttribute('aria-label', 'Replace your list');
  const tools = el('div', 'tools');
  tools.append(button('key go', 'Replace list', () => {
    const logo = c.newLogo(mark(), r.mark) ? r.mark : null, m = logo ? { kind: 'none' } : r.mark;
    Object.assign(S, { ...SIZE_KEYS(r), sizeNote: '', owner: r.owner, qr: r.qr, prefix: r.prefix, startNo: r.startNo, extraCols: r.extraCols, groups: r.groups, groupsRev: r.groupsRev, inputs: r.inputs, route: r.route, paper: r.paper, examples: false, panel: null, plan: null });
    swapBoxes(r.boxes.length ? r.boxes : [c.blankBox(c.nextId([], r.prefix))]);
    if (!logo) applyMark(m); else { S.markTab = 'up'; S.logo = null; S.pending = { ...logo, white: false }; }
    syncInputs(); renderPanel(); buildList(); showRow(); changed(); remember(); showLogoSpot();
    if (r.sizesLost) { S.sizeNote = sizesLostNote(r.sizesLost); refresh(); }
    if (r.groupsAdded?.length) { S.groupNote = groupsAddedNote(r.groupsAdded); refresh(); }
  }), button('key', 'Cancel', closePanel));
  p.append(el('h3', '', `Replace your list with ${n} box${n === 1 ? '' : 'es'}?`), el('p', 'small', `From ${r.file}. The ${S.boxes.length} box${S.boxes.length === 1 ? '' : 'es'} here now will be gone unless you export them first.`), tools);
}

function sheetPanel(p) {
  const r = S.plan, n = r.boxes.length, base = S.examples ? 0 : S.boxes.length, parts = [`${n} box${n === 1 ? '' : 'es'}`];
  p.setAttribute('aria-label', 'Spreadsheet import');
  if (r.added.length) parts.push(`${r.added.length} new group${r.added.length === 1 ? '' : 's'}`);
  if (r.skipped.length) parts.push(`${r.skipped.length} row${r.skipped.length === 1 ? '' : 's'} skipped`);
  if (r.kept.length) parts.push(`${r.kept.length} column${r.kept.length === 1 ? '' : 's'} kept`);
  const detail = [`From ${r.file}.`];
  if (r.added.length) detail.push(`New groups: ${r.added.join(', ')}.`);
  if (r.kept.length) detail.push(`Kept with each box, never printed: ${r.kept.join(', ')}.`);
  p.append(el('h3', '', parts.join(', ')), el('p', 'small', detail.join(' ')));
  r.skipped.slice(0, 8).forEach((s) => { const [a, b] = s.split(': '); p.append(strip('warn', a, `${b} It wasn't added.`)); });
  if (r.skipped.length > 8) p.append(el('p', 'small', `And ${r.skipped.length - 8} more rows.`));
  (r.sizeNotes || []).slice(0, 4).forEach((s) => { const [a, b] = s.split(': '); p.append(strip('warn', a, b)); });
  r.iconNotes.slice(0, 4).forEach((s) => { const [a, b] = s.split(': '); p.append(strip('warn', a, b)); });
  const apply = (boxes, cols) => { swapBoxes(boxes); boxes.forEach((b) => { if (!b.icon) guess(b); }); Object.assign(S, { extraCols: cols, groups: r.groups, examples: false, panel: null, plan: null }); renderPanel(); buildList(); showRow(); changed(); remember(); };
  const tools = el('div', 'tools'), add = button('key go', 'Add to list', () => (S.examples ? apply(r.boxes, r.kept) : apply(S.boxes.concat(r.boxes), c.mergeCols(S.extraCols, r.kept)))), rep = button('key', 'Replace list', () => apply(r.boxes, r.kept));
  add.disabled = !n || base + n > c.MAX_BOXES; rep.disabled = !n || n > c.MAX_BOXES;
  tools.append(add, rep, button('key', 'Cancel', closePanel));
  if (base + n > c.MAX_BOXES) p.append(strip('bad', 'Too many boxes', `The list holds up to ${c.MAX_BOXES}. This would make ${base + n}.`));
  p.append(tools);
}

// ---------- label sizes (BX-U25, BX-S25, BX-S26) ----------
const CHECK_ICON = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.500l4.500 4.500L19 7.500"/></svg>';
// The size at its own proportions, or dashed while it has none
function shape(z) {
  const w = el('span', 'shape'), i = el('i', c.measured(z) ? '' : 'none'); if (c.measured(z)) { const k = 68 / 150; i.style.width = `${Math.min(68, z.w * k)}px`; i.style.height = `${Math.max(6, z.h * k)}px`; }
  w.append(i); return w;
}
const plainStatus = (z) => (/^Published/.test(z.status) ? 'Not test printed' : z.status);
// The list of sizes: on a type in Template Design, and beside the list for one label (BX-R189)
function sizeList(host, { current, auto, pick, use, edit = false }) {
  host.textContent = '';
  const row = (z, title, sub, more, on, run) => {
    const b = el('button', 'so'), t = el('span', 'sot'); b.type = 'button'; b.setAttribute('aria-pressed', String(on)); b.onclick = run;
    t.append(el('b', '', title), el('span', 'small', sub)); if (more) t.append(el('span', '', more));
    b.append(shape(z), t); if (on) b.insertAdjacentHTML('beforeend', CHECK_ICON); return b;
  };
  const list = el('div', 'sol'), show = (z) => c.sizeShows(S, z, measure, mark().kind !== 'none'), sizes = c.allSizes(S), own = sizes.filter((z) => z.own);
  if (edit) {
    list.append(el('span', 'micro', 'Choose a size to edit'));
    own.forEach((z) => list.append(row(z, z.name, c.measured(z) ? `${c.dims(z)} · ${z.status}` : z.status, '', false, () => openForm({ id: z.id }))));
  } else {
    if (auto) list.append(row(auto.z, auto.title, `${c.dims(auto.z)} · ${auto.words}`, '', !current, () => pick('')));
    if (own.length) list.append(el('span', 'micro', 'Your sizes'));
    sizes.forEach((z) => {
      if (z.id === c.PROFILES[0].id) list.append(el('span', 'micro', 'Built in'));
      list.append(row(z, z.name.replace(/^Milwaukee /, ''), c.measured(z) ? `${c.dims(z)} · ${plainStatus(z)}` : z.status, show(z), z.id === current, () => pick(z.id)));
    });
  }
  const tools = el('div', 'tools'); tools.append(button('key', 'Add a size', () => openForm(use), PLUS_ICON));
  if (own.length) tools.append(button('key', edit ? 'Back to sizes' : use.label ? 'Edit sizes' : 'Edit your sizes', () => { sizeList(host, { current, auto, pick, use, edit: !edit }); host.querySelector('.so')?.focus(); }));
  host.append(list, tools);
  return tools;
}

const typeEls = {};
function buildTypes() {
  c.TYPES.forEach((t) => {
    const row = el('div', 'stype'), name = el('span', 'stn', t.name), body = el('div', 'stb'), b = button('tm sizeb', '', () => (S.picking === t.id ? closePick(true) : openPick(t.id))), list = el('div', 'sopen'), count = el('span', 'small');
    list.hidden = true; b.setAttribute('aria-expanded', 'false');
    list.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closePick(true); } });
    body.append(b, list, count); row.append(name, body); $('sizeTypes').append(row); typeEls[t.id] = { row, name, b, list, count };
  });
}
function paintTypes() {
  const inUse = c.typesInUse(S), on = (t) => inUse.includes(t) || !!S.sizeFor[t.id] && t.id !== 'box', shown = c.TYPES.filter(on), one = shown.length === 1;
  $('sizesTitle').textContent = one ? 'Label size' : 'Label sizes'; $('sizeTypes').classList.toggle('one', one);
  c.TYPES.forEach((t) => {
    const e = typeEls[t.id], z = c.typeSize(S, t.id), auto = t.after && !c.sizeById(S, S.sizeFor[t.id]), after = t.after && c.TYPES.find((x) => x.id === t.after).name;
    e.row.hidden = !on(t); if (e.row.hidden) return;
    e.b.classList.toggle('auto', !!auto); e.b.replaceChildren(el('span', '', auto ? `Same as ${after}` : z.name), el('span', c.measured(z) ? 'mono' : 'wait', c.dims(z)), el('i', 'car'));
    e.b.setAttribute('aria-label', `Size for ${t.name.toLowerCase()}: ${auto ? `same as ${after}, ` : ''}${z.name}, ${c.dims(z)}`);
    const all = S.boxes.filter((b) => c.labelType(b.id) === t.id), n = all.length, q = all.reduce((a, b) => a + (String(b.name).trim() ? c.clampQty(b.qty) : 0), 0);
    e.count.textContent = one ? '' : `${n} label${n === 1 ? '' : 's'} · ${q} to print`;
  });
}
function openPick(type) {
  closeForm(); closePick(); S.picking = type;
  const t = c.TYPES.find((x) => x.id === type), e = typeEls[type], after = t.after && c.TYPES.find((x) => x.id === t.after);
  sizeList(e.list, { current: S.sizeFor[type], use: { use: type }, auto: after && { z: c.typeSize(S, after.id), title: `Same as ${after.name}`, words: `follows ${after.name} when it changes` },
    pick: (id) => { S.sizeFor[type] = id; closePick(true); changed(); } });
  e.list.hidden = false; e.b.setAttribute('aria-expanded', 'true'); refresh(true);
  e.list.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
}
function closePick(back) {
  const e = typeEls[S.picking]; S.picking = null; if (!e) return;
  e.list.hidden = true; e.list.textContent = ''; e.b.setAttribute('aria-expanded', 'false'); if (back) e.b.focus({ preventScroll: true }); refresh(true);
}
// For one label, beside the list (BX-R184, BX-R208)
function sizePanel(p) {
  const i = S.plan.index, b = S.boxes[i], t = c.TYPES.find((x) => x.id === c.labelType(b.id)), body = el('div', 'sizepick');
  p.setAttribute('aria-label', 'Label size'); p.append(el('h3', '', `Label size for ${b.id || `box ${i + 1}`}`), body);
  const tools = sizeList(body, { current: b.size || '', use: { label: b.k }, auto: { z: c.typeSize(S, t.id), title: 'Automatic', words: `follows ${t.name}` },
    pick: (id) => { if (id) b.size = id; else delete b.size; const { panel, plan: at } = S; S.panel = null; S.plan = null; renderPanel(); changed(); goBack(panel, at); } });
  const end = el('div', 'tools'); end.append(...tools.childNodes, el('span', 'sp'), button('key', 'Close', closePanel)); tools.remove(); p.append(end);
}

// Adding or editing a size (BX-R180 to BX-R182, BX-R186). f.use is a type, and f.label the one label it was opened from.
const formNum = (v, r) => { const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) && n >= r.min && n <= r.max ? n : null; };
function formSize() {
  const f = S.form, w = formNum(f.w, c.CUSTOM.W), h = formNum(f.h, c.CUSTOM.H), ok = w != null && h != null;
  return ok ? { id: f.id, name: f.name.trim() || 'New size', w, h, status: f.checked ? 'Checked on my box' : 'Not test printed', own: true } : c.labelSize(S, S.boxes[S.sel]);
}
function openForm({ id, use, label } = {}) {
  closePick(); if (S.panel) closePanel();
  if (!id && S.sizes.length >= c.MAX_SIZES) { S.sizeNote = `This list holds up to ${c.MAX_SIZES} sizes of your own. Edit or remove one first.`; return refresh(); }
  const z = id && S.sizes.find((x) => x.id === id), types = c.typesInUse(S);
  S.form = { id: z ? id : '', name: z ? z.name : '', w: z?.w ?? '', h: z?.h ?? '', checked: !!z?.checked, use: use || (label || z ? '' : types.length > 1 ? 'drawer' : 'box'), label: label || '', from: document.activeElement };
  const p = $('sizeForm'); p.hidden = false; p.className = 'panel'; p.textContent = ''; p.setAttribute('role', 'group'); p.setAttribute('aria-label', z ? `Edit ${z.name}` : 'Add a size');
  const f = S.form, lab = (words, input) => { const l = el('label', 'f'); l.append(el('span', '', words), input); return l; }, inp = (key, cls, hint, max) => { const e = el('input', `in ${cls}`); e.value = f[key]; e.placeholder = hint || ''; if (max) e.maxLength = max; e.autocomplete = 'off'; e.oninput = () => { f[key] = e.value; f.said = ''; paintForm(); refresh(true); }; e.onkeydown = (ev) => { if (ev.key === 'Enter') saveForm(); }; return e; };
  const name = inp('name', '', 'Such as Sortainer drawer', c.SIZE_NAME), w = inp('w', 'm', `${c.CUSTOM.W.min} to ${c.CUSTOM.W.max}`), h = inp('h', 'm', `${c.CUSTOM.H.min} to ${c.CUSTOM.H.max}`), wh = el('div', 'fields'), note = el('div', 'strips'), ck = el('label', 'ck'), t = el('input');
  w.inputMode = h.inputMode = 'decimal'; wh.append(lab('Width, mm', w), lab('Height, mm', h));
  t.type = 'checkbox'; t.checked = f.checked; t.onchange = () => { f.checked = t.checked; refresh(true); }; ck.append(t, el('span', '', 'Checked on my box'));
  p.append(el('h3', '', z ? `Edit ${z.name}` : 'Add a size'), lab(`Name · up to ${c.SIZE_NAME} characters`, name), wh, note);
  if (z) p.append(ck);
  else {
    const seg = el('div', 'segc wrap'), box = el('div', 'f'), b = label && S.boxes.find((x) => x.k === label), opts = [...(b ? [['', `Only ${b.id || 'this label'}`]] : []), ...types.map((x) => [x.id, types.length > 1 ? x.name : 'This list']), ...(b ? [] : [['', 'Not yet']])];
    seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Use it for');
    opts.forEach(([v, words]) => { const o = button('', words, () => { f.use = v; seg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === o))); }); o.setAttribute('aria-pressed', String(f.use === v)); seg.append(o); });
    box.append(el('span', '', 'Use it for'), seg); p.append(box);
  }
  const tools = el('div', 'tools'); tools.append(button('key go', 'Save size', saveForm), button('key', 'Cancel', () => closeForm(true)));
  if (z && c.typeSizeId(S, 'box') !== id) tools.append(el('span', 'sp'), button('key', 'Remove size', () => dropSize(id)));
  p.append(tools); f.note = note; paintForm(); refresh(true);
  $('hlBox').scrollIntoView({ block: 'nearest' }); p.scrollIntoView({ block: 'nearest' }); (z && !c.measured(z) ? w : name).focus({ preventScroll: true });
}
function paintForm() {
  const f = S.form, empty = f.w === '' && f.h === ''; f.note.textContent = '';
  if (f.said) return f.note.append(strip('bad', 'Not saved', f.said));
  if (empty) return f.note.append(strip('warn', 'Not measured', 'You can save the name now. Labels at this size wait until you fill in the width and height.'));
  const z = formSize(), w = formNum(f.w, c.CUSTOM.W), h = formNum(f.h, c.CUSTOM.H); if (w == null || h == null) return;
  const cap = c.lieneCapacity(z.w, z.h, S.inputs).n, n = f.id ? c.sizeUse(S, f.id) : 0, qr = S.qr !== false && c.sizeShows(S, z, measure).includes('QR') && z.w / z.h < 2.2;
  f.note.append(el('p', 'small note', `${c.sizeShows(S, z, measure, mark().kind !== 'none')}. ${qr ? 'A code needs a card about 49 mm tall. ' : ''}${cap} label${cap === 1 ? '' : 's'} per Liene sheet.${f.id ? ` ${n ? `${n} label${n === 1 ? ' uses' : 's use'}` : 'No labels use'} this size${n ? '' : ' yet'}.` : ''}`));
}
function saveForm() {
  const f = S.form, name = f.name.trim(), empty = f.w === '' && f.h === '', num = (v) => String(v).replace(',', '.');
  f.said = c.sizeNameError(S, name, f.id) || (empty ? '' : c.rangeError(c.CUSTOM.W, num(f.w)) || c.rangeError(c.CUSTOM.H, num(f.h)));
  if (f.said) return paintForm();
  const v = { name, w: empty ? null : formNum(f.w, c.CUSTOM.W), h: empty ? null : formNum(f.h, c.CUSTOM.H), checked: !empty && f.checked };
  let id = f.id;
  if (id) Object.assign(S.sizes.find((z) => z.id === id), v);
  else { id = `z${Math.random().toString(36).slice(2, 10)}`; S.sizes.push({ id, ...v }); if (f.use) S.sizeFor[f.use] = id; else if (f.label) { const b = S.boxes.find((x) => x.k === f.label); if (b) b.size = id; } }
  closeForm(true); changed();
}
function closeForm(back) {
  const f = S.form; if (!f) return; S.form = null; const p = $('sizeForm'); p.hidden = true; p.className = ''; p.textContent = ''; refresh(true);
  if (back) (f.from?.isConnected && f.from.offsetParent ? f.from : $('addSize')).focus({ preventScroll: true });
}
const sizeSnapshot = () => ({ sizes: JSON.parse(JSON.stringify(S.sizes)), sizeFor: { ...S.sizeFor }, at: S.boxes.map((b) => [b.k, b.size, b.qty]) });
function putBack(u, qty) { const at = new Map(u.at.map((x) => [x[0], x])); S.boxes.forEach((b) => { const x = at.get(b.k); if (!x) return; if (x[1] && c.sizeById(S, x[1])) b.size = x[1]; else delete b.size; if (qty) b.qty = x[2]; }); }
function dropSize(id) {
  const u = sizeSnapshot(), z = S.sizes.find((x) => x.id === id), moved = c.removeSize(S, id); if (moved < 0) return;
  closeForm(); changed();
  S.sizeUndo = { ...u, title: `${z.name} removed`, words: moved ? `${moved} label${moved === 1 ? ' takes' : 's take'} the size for ${moved === 1 ? 'its' : 'their'} type again.` : 'No labels used it.' }; refresh(); $('addSize').focus({ preventScroll: true });
}
function undoSize() { const u = S.sizeUndo; S.sizes = u.sizes; S.sizeFor = u.sizeFor; putBack(u); changed(); $('addSize').focus({ preventScroll: true }); }

// ---------- change several (BX-S27, BX-R203 to BX-R205, BX-R215) ----------
const typeKey = (b) => c.labelType(b.id);
const shownSeveral = () => S.boxes.filter((b) => S.several.types.has(typeKey(b)) && (!S.several.group || b.groupId === S.several.group));
function openSeveral() {
  if (S.panel) closePanel(); closeForm(); closePick(); c.withKeys(S.boxes); holdPlace();
  const types = c.typesInUse(S).filter((t) => S.boxes.some((b) => typeKey(b) === t.id));
  S.several = { types: new Set(types.map((t) => t.id)), group: '', picked: new Set(), left: 0, size: undefined, qty: '' }; S.sevUndo = null;
  $('area2').classList.add('several'); ['severalBar', 'severalList', 'severalForm'].forEach((id) => { $(id).hidden = false; });
  severalBar(types); severalList(); severalForm(); refresh(); $('listrows').scrollIntoView({ block: 'nearest' }); $('severalBar').querySelector('button')?.focus({ preventScroll: true });
}
function closeSeveral(back) {
  if (!S.several) return; S.several = null; $('area2').classList.remove('several');
  ['severalBar', 'severalList', 'severalForm'].forEach((id) => { $(id).hidden = true; $(id).textContent = ''; });
  refresh(); toPlace(); if (back) ($('several').offsetParent ? $('several') : $('several2')).focus({ preventScroll: true });
}
function severalBar(types) {
  const v = S.several, bar = $('severalBar'), seg = el('div', 'segc'); bar.textContent = '';
  seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Show');
  types.forEach((t) => { const b = button('', `${t.name} ${c.typeCount(S, t.id)}`, () => { if (v.types.has(t.id) && v.types.size > 1) v.types.delete(t.id); else v.types.add(t.id); b.setAttribute('aria-pressed', String(v.types.has(t.id))); severalList(); }); b.setAttribute('aria-pressed', 'true'); seg.append(b); });
  const wrap = el('span', 'tm gp'), sel = el('select'); sel.setAttribute('aria-label', 'Group'); [['', 'All groups'], ...S.groups.filter((g) => S.boxes.some((b) => b.groupId === g.id)).map((g) => [g.id, g.name])].forEach(([id, n]) => { const o = el('option', '', n); o.value = id; sel.append(o); });
  sel.onchange = () => { v.group = sel.value; severalList(); }; wrap.append(sel);
  if (types.length > 1) bar.append(seg);
  bar.append(wrap, el('span', 'sp'), button('key', 'Select all shown', () => { const { pick, left } = c.selectAll(S.boxes, shownSeveral()); pick.forEach((b) => v.picked.add(b.k)); v.left = left.filter((b) => !v.picked.has(b.k)).length; severalList(); }), button('key', 'Clear', () => { v.picked.clear(); v.left = 0; severalList(); }));
}
function severalList() {
  const v = S.several, host = $('severalList'), y = host.scrollTop, on = document.activeElement?.dataset?.k, shown = shownSeveral(), keys = new Set(shown.map((b) => b.k)); host.textContent = '';
  [...v.picked].forEach((k) => { if (!keys.has(k)) v.picked.delete(k); }); // only what's shown can change
  const head = el('div', 'vr vh'); ['', 'ID', 'Name', 'Group', 'Label size', 'Qty'].forEach((t) => head.append(el('span', '', t))); host.append(head);
  shown.forEach((b) => {
    const r = el('label', `vr${v.picked.has(b.k) ? ' on' : ''}`), t = el('input'), nm = el('b', '', b.name || 'No name'), g = groupOf(b.groupId), gp = el('span', 'vg'), sw = el('i', 'sw'), z = c.labelSize(S, b), sides = c.hasSides(S.boxes, b);
    t.type = 'checkbox'; t.checked = v.picked.has(b.k); t.dataset.k = b.k; t.setAttribute('aria-label', `${b.id} ${b.name}${sides ? ', prints as left and right' : ''}`);
    t.onchange = () => { if (t.checked) v.picked.add(b.k); else v.picked.delete(b.k); r.classList.toggle('on', t.checked); paintSeveral(); };
    if (sides) nm.append(el('span', 'small', ' · prints as left and right'));
    sw.style.background = g.color; gp.append(sw, g.name);
    r.append(t, el('span', 'mono', b.id), nm, gp, el('span', c.measured(z) ? 'small' : 'wait', `${c.ownSize(S, b) || !c.measured(z) ? '' : 'Auto · '}${c.dims(z)}`), el('span', 'mono', String(b.qty))); host.append(r);
  });
  if (!shown.length) host.append(el('p', 'small note', 'No labels match. Choose another type or group.'));
  host.scrollTop = y; if (on) host.querySelector(`[data-k="${on}"]`)?.focus({ preventScroll: true });
  paintSeveral();
}
function severalForm() {
  const v = S.several, p = $('severalForm'); p.textContent = ''; p.className = 'panel';
  const lab = (words, input) => { const l = el('label', 'f'); l.append(el('span', '', words), input); return l; }, wrap = el('span', 'tm'), sel = el('select'), add = (host, val, words) => { const o = el('option', '', words); o.value = val; host.append(o); };
  add(sel, 'leave', 'Leave as it is'); add(sel, '', 'Automatic, by type');
  const sizes = c.allSizes(S), grp = (label, list) => { if (!list.length) return; const g = el('optgroup'); g.label = label; list.forEach((z) => add(g, z.id, `${z.name.replace(/^Milwaukee /, '')} · ${c.dims(z)}`)); sel.append(g); };
  grp('Your sizes', sizes.filter((z) => z.own)); grp('Built in', sizes.filter((z) => !z.own));
  sel.value = v.size === undefined ? 'leave' : v.size; sel.onchange = () => { v.size = sel.value === 'leave' ? undefined : sel.value; paintSeveral(); }; wrap.append(sel);
  const q = el('input', 'in m'); q.type = 'number'; q.min = 0; q.max = 99; q.placeholder = 'Leave as it is'; q.value = v.qty; q.oninput = () => { v.qty = q.value; paintSeveral(); };
  const fields = el('div', 'sevf'); fields.append(lab('Label size', wrap), lab('Quantity', q));
  const tools = el('div', 'tools'), go = button('key go', 'Change labels', applySeveral); go.id = 'severalGo'; tools.append(go, button('key', 'Close', () => closeSeveral(true)));
  const say = el('p', 'small'), left = el('p', 'small'), title = el('h3'); title.id = 'severalTitle'; say.id = 'severalSay'; say.setAttribute('role', 'status'); left.id = 'severalLeft';
  p.append(title, fields, say, tools, left);
}
// BX-R205: says what will change before it does
function paintSeveral() {
  const v = S.several, n = v.picked.size, qty = v.qty === '' ? null : c.clampQty(v.qty), does = v.size !== undefined || qty != null, many = (k) => `${k} label${k === 1 ? '' : 's'}`;
  $('fill').textContent = `${shownSeveral().length} shown · ${n} ticked`; if (!$('severalGo')) return;
  $('severalTitle').textContent = n ? `Change ${many(n)}` : 'Change several'; $('severalGo').textContent = n ? `Change ${many(n)}` : 'Change labels'; $('severalGo').disabled = !n || !does;
  const say = [], picked = S.boxes.filter((b) => v.picked.has(b.k));
  if (!n) say.push('Tick the labels you want to change.'); else if (!does) say.push('Choose a size, a quantity or both.');
  if (n && v.size !== undefined) { const z = v.size && c.sizeById(S, v.size); say.push(!z ? `${many(n)} ${n === 1 ? 'takes the size for its' : 'take the size for their'} type.` : `${many(n)} ${n === 1 ? 'takes' : 'take'} the ${z.name} size.${c.measured(z) ? '' : ` When you type its width and height, ${n === 1 ? 'it follows' : `all ${n} follow`}.`}`); }
  if (n && qty != null) { const was = new Set(picked.map((b) => b.qty)); say.push(`${many(n)} ${n === 1 ? 'changes' : 'change'} ${was.size === 1 ? `from quantity ${[...was][0]} ` : ''}to ${was.size === 1 ? '' : 'quantity '}${qty}.`); }
  $('severalSay').textContent = say.join(' ');
  $('severalLeft').hidden = !v.left; $('severalLeft').textContent = `Select all left out ${v.left} drawer${v.left === 1 ? '' : 's'} that print${v.left === 1 ? 's' : ''} as a left and a right label. Tick one to add it.`;
}
function applySeveral() {
  const v = S.several, u = sizeSnapshot(), qty = v.qty === '' ? null : c.clampQty(v.qty), picked = v.picked, z = v.size && c.sizeById(S, v.size), n = c.changeSeveral(S.boxes, picked, { size: v.size, qty });
  const words = [v.size === undefined ? '' : z ? `the ${z.name} size` : 'automatic size', qty == null ? '' : `quantity ${qty}`].filter(Boolean).join(' and ');
  Object.assign(v, { picked: new Set(), left: 0, size: undefined, qty: '' });
  buildList(); changed(); S.sevUndo = { ...u, words: n ? `${n} label${n === 1 ? '' : 's'} changed to ${words}.` : 'Those labels already had that.' }; severalList(); severalForm(); refresh();
  $('a2Strips').querySelector('.health .key')?.focus({ preventScroll: true });
}
function undoSeveral() { const u = S.sevUndo; putBack(u, true); buildList(); changed(); if (S.several) { severalList(); } }

// ---------- files ----------
function fileError(msg) { S.fileNote = msg; refresh(); }
async function openFile(file) {
  S.fileNote = '';
  if (!file || (S.own && !S.tour)) return; // the list comes from Tool Ctrl
  if (file.size > c.MAX_FILE) return fileError('That file is over 5 MB.');
  const name = file.name, lower = name.toLowerCase();
  try {
    if (lower.endsWith('.json')) {
      let r; try { r = c.readList(JSON.parse(await file.text())); } catch { return fileError("That file isn't a box list."); }
      if (r.boxes.length > c.MAX_BOXES) return fileError(`The list holds up to ${c.MAX_BOXES}. That file has ${r.boxes.length}.`);
      return openPanel('list', { ...r, file: name });
    }
    if (!lower.endsWith('.xlsx') && !lower.endsWith('.csv') && !lower.endsWith('.xls')) return fileError('Open a .json list, an .xlsx file or a .csv file.');
    const table = lower.endsWith('.csv') ? c.parseCsv(await file.text()) : await c.readXlsx(await file.arrayBuffer());
    const read = c.readTable(table);
    if (read.error) return fileError(read.error);
    openPanel('sheet', { ...c.planImport(S, read, S.examples ? [] : S.boxes), file: name });
  } catch (e) { fileError(e.message === c.OLD_XLS ? c.OLD_XLS : "That file couldn't be read. Save it again as .xlsx or .csv."); }
}

// A logo is checked, then waits on the acknowledgement. Nothing is stored or drawn before that (BX-R110).
function logoError(msg) { S.logoNote = msg; S.pending = null; refresh(); showLogoSpot(); }
// Logo messages sit where the file was chosen, so show that spot if it's off screen (BX-R114)
function showLogoSpot() {
  const first = $('logoSpot').firstElementChild; if (!first) return;
  first.scrollIntoView({ block: 'nearest' });
  if (S.pending) first.focus({ preventScroll: true });
}
const backToLogo = () => (S.logo ? $('replaceLogo') : $('chooseLogo')).focus({ preventScroll: true });
function openLogo(file) {
  S.logoNote = '';
  if (!file) return;
  const lower = file.name.toLowerCase();
  if (!/\.(png|jpe?g|webp|svg)$/.test(lower)) return logoError(`${file.name} isn't a file Box Ctrl can open. Use PNG, JPEG, WebP or SVG, up to 5 MB.`);
  if (file.size > c.MAX_FILE) return logoError(`${file.name} is over 5 MB. Use a smaller file.`);
  // Drawn only as an image, so scripts and links in an SVG can't run or load (BX-R42)
  const url = URL.createObjectURL(file), img = new Image();
  img.onload = () => {
    const w = img.naturalWidth || 640, h = img.naturalHeight || 640, k = c.LOGO_EDGE / Math.max(w, h), cv = el('canvas');
    cv.width = Math.round(w * k); cv.height = Math.round(h * k);
    const ctx = cv.getContext('2d');
    try {
      ctx.drawImage(img, 0, 0, cv.width, cv.height);
      const d = ctx.getImageData(0, 0, cv.width, cv.height).data; let seen = 0, light = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 40) { seen++; if (d[i] > 235 && d[i + 1] > 235 && d[i + 2] > 235) light++; }
      S.pending = { kind: 'img', src: cv.toDataURL('image/png'), file: file.name, w: cv.width, h: cv.height, origW: w, white: seen > 0 && light / seen > 0.95 };
      S.logoNote = ''; S.panel === 'icons' && closePanel(); refresh(); showLogoSpot();
    } catch { logoError(`${file.name} wouldn't draw. Try a PNG.`); }
    URL.revokeObjectURL(url);
  };
  img.onerror = () => { URL.revokeObjectURL(url); logoError(`${file.name} wouldn't draw. Try a PNG.`); };
  img.src = url;
}
function logoPanel(host) {
  const f = S.pending, d = el('div', 'panel');
  d.setAttribute('role', 'alertdialog'); d.setAttribute('aria-label', 'Before you add this logo');
  const tools = el('div', 'tools');
  tools.append(button('key go', 'I own it or have permission', () => {
    const fromRepo = S.pending.fromRepo; delete S.pending.fromRepo;
    S.logo = S.pending; S.markTab = 'up'; S.pending = null; acceptLogo(S.logo);
    if (fromRepo) { S.repoLogo = null; S.syncState = 'ok'; save(); refresh(); if (S.own) K.later(300); else syncNow(); } else changed();
    backToLogo();
  }), button('key', 'Cancel', () => { S.pending = null; refresh(); backToLogo(); }));
  d.tabIndex = -1;
  const head = el('div', 'logohead'), name = el('div'), thumb = el('img', 'logothumb');
  thumb.src = f.src; thumb.alt = '';
  name.append(el('h3', '', 'Before you add this logo'), el('p', 'small mono', `${f.file} · ${f.w} × ${f.h} px`));
  head.append(thumb, name);
  d.append(head,
    el('p', 'note', "Only add a logo you own or have permission to use. You're responsible for how you use it, including any trademark or copyright in it. Box Ctrl doesn't check logos. It keeps the logo in this browser, and in your own GitHub repo if you connect one, and takes no responsibility for your use of it."), tools);
  d.querySelector('.note').style.fontSize = 'var(--t-cap)';
  host.append(d);
}

function download(blob, name) {
  const a = el('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// ---------- saving and printing ----------
const PX = 300 / 25.4;
const plan = () => c.printPlan(S, { off: S.skip });
const sheetSize = (z) => `${z.w}x${z.h}`;
const blobOf = (canvas) => new Promise((r) => canvas.toBlob(r, 'image/png'));

async function saveSheets(which) {
  const list = which ?? plan().on.flatMap((row) => row.pages.map((_, i) => ({ row, i }))), n = list.length, note = $('saveNote');
  if (!n || S.saving) return;
  S.saving = true; refresh();
  try {
    const files = [], held = list.map(({ row, i }) => row.pages[i]);
    for (const [at, { row, i }] of list.entries()) {
      note.textContent = `Saving sheet ${at + 1} of ${n}…`;
      await new Promise((r) => setTimeout(r));
      const canvas = el('canvas'); drawSheet(canvas, row.pages[i], row, PX);
      files.push({ name: c.sheetName(i, row.sheets, undefined, sheetSize(row.size)), blob: await blobOf(canvas) });
    }
    const phone = matchMedia('(pointer:coarse)').matches;
    if (phone && navigator.canShare) {
      const shared = files.map((f) => new File([f.blob], f.name, { type: 'image/png' }));
      if (navigator.canShare({ files: shared })) {
        try { await navigator.share({ files: shared }); K.saved(held); note.textContent = `Saved ${files.length} sheet${files.length === 1 ? '' : 's'}.`; }
        catch (e) { note.textContent = e.name === 'AbortError' ? 'Not saved.' : "Couldn't share the sheets. Try again."; }
        return;
      }
    }
    if (files.length === 1) download(files[0].blob, files[0].name);
    else download(c.makeZip(await Promise.all(files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.blob.arrayBuffer()) })))), c.zipName());
    K.saved(held);
    note.textContent = `Saved ${files.length} sheet${files.length === 1 ? '' : 's'}.`;
  } finally { S.saving = false; refresh(true); }
}

// One image per page at true size, through the browser's print dialog (BX-R85)
async function printOffice() {
  const groups = plan().on.flatMap((row) => row.pages.map((g) => [g, row])), P = c.PAPER[S.paper], area = $('printArea');
  if (!groups.length) return;
  $('pageSize').textContent = `@page{size:${P.W}mm ${P.H}mm;margin:0}`;
  area.textContent = '';
  const loads = [];
  for (const [g, row] of groups) {
    const canvas = el('canvas'); drawOfficePage(canvas, g, row, PX);
    const img = el('img', 'printpage'); img.style.width = `${P.W}mm`; img.style.height = `${P.H}mm`; img.alt = '';
    loads.push(new Promise((r) => { img.onload = r; })); img.src = canvas.toDataURL('image/png'); area.append(img);
  }
  await Promise.all(loads);
  addEventListener('afterprint', () => K.saved(groups.map(([g]) => g)), { once: true });
  window.print();
}

// ---------- tutorial (BX-R120 to BX-R129) ----------
const TOUR = [
  { area: 'a1Strips', target: 'hlBox', title: 'Pick the label size', words: 'Everything starts with the space the label sits in. Pick a size here, or press Add a size and type your own width and height. A list with drawers gets a size for those too. We\'ve picked the Systainer standard card, 80 × 52 mm.' },
  { area: 'a1Strips', target: 'hlMark', title: 'Add a logo', words: "This is your mark. It prints bottom right on every label. We've added a sample logo here. For your own, press Choose logo file or drop it in, and Box Ctrl asks you to confirm you own it or have permission." },
  { area: 'a1Strips', target: 'hlOwner', title: 'Add an owner line', words: 'This prints bottom left on every label, so a box finds its way home. Try your own wording, or leave it blank.' },
  { area: 'a2Strips', target: 'boxes', title: 'Fill in a box', words: 'This part changes on each label. Type the name, kind and contents, and the icon button picks an icon. Open file brings in a whole spreadsheet.' },
  { area: 'a2Strips', target: 'addCatalog', open: true, title: 'Add standard tools', words: "You don't have to type your tools. Standard tools from Festool, Milwaukee, DEWALT, Bosch and Makita are already loaded. Pick a maker, pick a tool, and it adds a box in that maker's group, ready to edit. Try one. The magnifier on a row fills in just that box." },
  { area: 'a2Strips', target: 'openGroups', title: 'Colour a group', words: "Groups colour the band, so you can read a shelf at a glance. Each maker already has one. Press Manage groups to change a colour, and every box in it follows." },
  { area: 'a2Strips', target: 'art2', title: 'Check the label', words: 'This is the selected box, as it prints. Pick another row to see it. Anything too small or left off shows up as a note, with what to do.' },
  { area: 'a3Strips', target: 'routeSeg', title: 'Print', words: 'Liene PixCut gives you sheets of three, with the exact settings to type into the Liene app. Office printer gives you pages with crop marks, to print on card stock and trim. Try both.' },
];
function startTour() {
  const keep = ['sizes', 'sizeFor', 'sizesRev', 'custom', 'owner', 'qr', 'prefix', 'startNo', 'extraCols', 'groups', 'boxes', 'inputs', 'route', 'paper', 'sel', 'markTab', 'logo', 'textMark', 'iconMark', 'examples'];
  const saved = JSON.parse(JSON.stringify(Object.fromEntries(keep.map((k) => [k, S[k]]))));
  const sample = c.sampleState();
  Object.assign(S, sample, { markTab: 'up', logo: sample.mark, textMark: { text: '', frame: 'none' }, iconMark: '', examples: false, panel: null, plan: null, pending: null, logoNote: '', fileNote: '', skip: new Set(), sizeUndo: null, sevUndo: null, sizeNote: '' });
  delete S.mark; closeForm(); closePick(); closeSeveral();
  S.tour = { step: 0, done: false, saved };
  dismissOffer(); syncInputs(); renderPanel(); buildList(); refresh(); showStep();
}
function exitTour() {
  const saved = S.tour.saved;
  S.tour = null;
  Object.assign(S, saved, { panel: null, plan: null, pending: null, logoNote: '', fileNote: '' });
  document.querySelectorAll('.hl').forEach((e) => e.classList.remove('hl'));
  syncInputs(); renderPanel(); buildList(); showRow(); refresh();
  $('tourBtn').focus();
}
function showStep() {
  document.querySelectorAll('.hl').forEach((e) => e.classList.remove('hl'));
  const t = S.tour; if (!t || t.done) { refresh(); return; }
  const opened = S.panel === 'tools' && S.plan?.add;
  if (TOUR[t.step].open && !opened) openPanel('tools', { add: true });
  if (!TOUR[t.step].open && opened) closePanel();
  const step = TOUR[t.step], hid = step.target !== 'boxes' && !$(step.target).offsetParent && $('rest').contains($(step.target));
  if (step.target === 'boxes') $('boxes').scrollTop = 0;
  const target = step.target === 'boxes' ? $('boxes').querySelector('.rowwrap') : hid ? $('more') : $(step.target);
  target.classList.add('hl'); refresh();
  const smooth = !matchMedia('(prefers-reduced-motion:reduce)').matches;
  $(step.area).scrollIntoView({ block: 'center', behavior: smooth ? 'smooth' : 'auto' });
  $(step.area).querySelector('.coach .go')?.focus({ preventScroll: true });
}
function coach() {
  const t = S.tour, d = el('div', 'panel coach'); d.setAttribute('role', 'status');
  if (t.done) {
    const tools = el('div', 'tools');
    tools.append(button('key go', 'Start my own labels', exitTour), button('key', 'Save sample sheet', () => (S.route === 'office' ? printOffice() : saveSheets())));
    d.append(el('h3', '', "That's a full set of labels"), el('p', 'note', 'You picked a box size, added a logo and an owner line, filled in your boxes, saw the standard tools and set up a print. Save this sheet to try a print, or start your own. Your own list is just as you left it.'), tools);
    return d;
  }
  const step = TOUR[t.step], tools = el('div', 'tools');
  const next = button('key go', t.step === TOUR.length - 1 ? 'Finish' : 'Next', () => { if (t.step === TOUR.length - 1) { t.done = true; } else t.step++; showStep(); });
  const back = button('key', 'Back', () => { t.step--; showStep(); }); back.disabled = t.step === 0;
  tools.append(next, back, el('span', 'sp'), button('key', 'Exit tutorial', exitTour));
  d.append(el('span', 'micro', `Step ${t.step + 1} of ${TOUR.length} · ${step.title}`), el('p', 'note', step.words), tools);
  return d;
}
// The two top notices stay until someone says they've read them (BX-U22)
let noticesHidden = false;
try { noticesHidden = localStorage.getItem(READ) === NOTICE_VERSION; } catch { /* storage unavailable */ }
function showNotices() {
  ['printerNote', 'independentNote', 'noticeAck'].forEach((id) => { $(id).hidden = noticesHidden; });
  $('showNotices').hidden = !noticesHidden; $('noticesRead').checked = false;
}
function setNotices(hide) {
  noticesHidden = hide;
  try { if (hide) localStorage.setItem(READ, NOTICE_VERSION); else localStorage.removeItem(READ); } catch { /* storage unavailable */ }
  showNotices();
}

function dismissOffer() { S.tourSeen = true; try { localStorage.setItem(SEEN, '1'); } catch { /* storage unavailable */ } }

// ---------- refresh ----------
let sheetTimer = 0;
function renderSheets() {
  const box = $('sheets'), on = plan().on, office = S.route === 'office', unit = office ? 'Page' : 'Sheet', many = on.length > 1;
  box.textContent = '';
  on.forEach((row) => {
    const n = row.sheets, all = S.showAll.has(row.key), most = many && !all ? 3 : many ? n : 24; // BX-R216
    if (many) { const h = el('div', 'div'); h.append(el('b', '', row.title), el('span', 'mono', `${c.dims(row.size)} · ${n} ${unit.toLowerCase()}${n === 1 ? '' : 's'}`)); box.append(h); }
    row.pages.slice(0, most).forEach((g, i) => {
      const fig = el('figure', 'sheet'), canvas = el('canvas', office ? 'paper' : '');
      canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', `${many ? `${row.title}, ` : ''}${unit} ${i + 1} of ${n}, ${g.length} labels`);
      if (office) { drawOfficePage(canvas, g, row, 560 / c.PAPER[S.paper].W); canvas.style.width = '233px'; canvas.style.height = `${233 * c.PAPER[S.paper].H / c.PAPER[S.paper].W}px`; }
      else { drawSheet(canvas, g, row, 380 / 90); canvas.style.width = '189px'; canvas.style.height = '357px'; }
      fig.append(canvas, el('figcaption', 'small mono', `${unit} ${i + 1} of ${n} · ${g.length} label${g.length === 1 ? '' : 's'}`));
      if (!office && (many || n > 1)) fig.append(button('key', many ? 'Save this sheet' : `Save sheet ${i + 1}`, () => saveSheets([{ row, i }])));
      box.append(fig);
    });
    if (many && n > 3) { const b = button('key', all ? 'Show fewer' : `Show all ${n} ${unit.toLowerCase()}s`, () => { if (all) S.showAll.delete(row.key); else S.showAll.add(row.key); renderSheets(); }), w = el('div', 'tools more'); w.append(b); box.append(w); }
    else if (n > most) box.append(el('p', 'small', `And ${n - most} more. Save and Print include them all.`));
  });
}
// BX-U27, BX-R193: a line for each size with its tick. One size looks as it always has.
function printRows(p, office) {
  const host = $('printRows'), show = p.rows.length > 1 || p.wait.length > 0; $('printSizes').hidden = !show; host.textContent = '';
  if (!show) return;
  p.rows.forEach((row) => {
    const z = row.size, unit = office ? 'page' : 'sheet', r = el('div', `psize${row.on ? '' : ' off'}`), ck = el('label', 'ckb'), t = el('input'), words = el('span', 'pt');
    t.type = 'checkbox'; t.checked = row.on; t.disabled = !row.measured; t.dataset.key = row.key; t.setAttribute('aria-label', `Print ${row.title}, ${c.dims(z)}`);
    t.onchange = () => { if (t.checked) S.skip.delete(row.key); else S.skip.add(row.key); refresh(); $('printRows').querySelector(`[data-key="${row.key}"]`)?.focus({ preventScroll: true }); };
    const sub = !row.measured ? (z.name === row.title ? `${row.count} label${row.count === 1 ? '' : 's'} with ${row.count === 1 ? 'its' : 'their'} own size` : z.name) : `${z.name === row.title ? '' : `${z.name} · `}${c.dims(z)}${row.own && row.own < row.count ? ` · ${row.own} with their own size` : ''}`;
    words.append(el('b', '', row.title), el('span', 'small', sub)); ck.append(t); r.append(ck, shape(z), words, el('span', '', `${row.count} label${row.count === 1 ? '' : 's'}`));
    r.append(row.measured ? el('span', '', row.on ? `${row.sheets} ${unit}${row.sheets === 1 ? '' : 's'}, ${row.cap.n} on each` : 'Left out of this print') : el('span', 'wait', 'Waiting for a width and height'));
    if (!row.measured) r.append(button('key', 'Add size', () => openForm({ id: z.id })));
    host.append(r);
  });
}

// A note that comes or goes in one area doesn't move the area you're working in (BX-R210)
function refresh(keepNote) {
  const areas = [...document.querySelectorAll('.tier')], top = (e) => e.getBoundingClientRect().top, seen = (e) => { const b = e?.getBoundingClientRect(); return b && b.bottom > 0 && b.top < innerHeight; };
  const mine = document.activeElement?.closest?.('.tier'), hold = seen(mine) ? mine : areas.find(seen), was = hold && top(hold);
  draw(keepNote);
  if (hold && !S.tour && scrollY > 0) { const d = top(hold) - was; if (Math.abs(d) > 1) scrollBy(0, d); }
}
function draw(keepNote) {
  const size = S.form ? formSize() : c.labelSize(S, S.boxes[S.sel]), boxes = c.typeSize(S, 'box'), office = S.route === 'office', m = mark(), a1 = $('a1Strips'), a2 = $('a2Strips'), a3 = $('a3Strips');
  const inputBad = Object.keys(bad).filter((k) => bad[k]), notes = boxNotes(), p = plan(), total = p.all, sheets = p.sheets, unit = office ? 'page' : 'sheet', inUse = c.allSizes(S).filter((z) => c.measured(z) && c.sizeUse(S, z.id));
  const s = Math.min(1, (Math.max(...inUse.map((z) => z.h), 52) - 2 * S.inputs.B) / 49);

  // Area 1
  a1.textContent = ''; a2.textContent = ''; a3.textContent = '';
  if (S.examples && !S.tourSeen && !S.tour) a1.append(strip('', 'New here?', "The tutorial builds a sample set of labels with you, step by step. It won't touch your list.", { label: 'Start tutorial', run: startTour }, { label: 'Not now', run: () => { dismissOffer(); refresh(); } }));
  inputBad.forEach((k) => a1.append(strip('bad', k, bad[k])));
  const spot = $('logoSpot'); spot.textContent = '';
  if (S.logoNote) spot.append(strip('bad', 'Logo not added', S.logoNote));
  if (S.pending) logoPanel(spot);
  // BX-R190: what's left off, for each size
  if (inUse.length < 2 && notes.left.length) { const { z, dropped } = notes.left[0], d = [...dropped]; a1.append(strip('warn', 'Left off at this size', `A ${c.dims(z)} label has no room for ${d.join(', ')}, so ${d.length === 1 ? 'it doesn\'t' : 'they don\'t'} print. The name, kind, mark and ID stay.`)); }
  else notes.left.forEach(({ z, n, dropped, types }) => a1.append(strip('warn', `Left off at ${c.dims(z)}`, `${c.andList([...types])}: ${n} label${n === 1 ? ' leaves' : 's leave'} off ${c.leftWords([...dropped])}.`)));
  if (S.sizeUndo) a1.append(strip('ok', S.sizeUndo.title, S.sizeUndo.words, { label: 'Undo', run: undoSize }));
  if (S.sizeNote) a1.append(strip('warn', 'Label sizes', S.sizeNote));
  if (S.markTab === 'up' && S.logo && !S.logo.sample) {
    if (S.logo.origW < 160 * s) spot.append(strip('warn', 'Logo may print soft', `This logo is ${S.logo.origW} px wide. Sharp print needs about ${Math.round(319 * s)} px.`));
    if (S.logo.white) spot.append(strip('warn', 'Logo is nearly white', "It will vanish on the white footer. Use a darker version."));
  }
  const unmeasured = S.sizes.filter((z) => !c.measured(z) && c.sizeUse(S, z.id));
  state('a1State', inputBad.length ? `${inputBad.length} field${inputBad.length === 1 ? '' : 's'} to fix` : S.pending ? 'Waiting on you' : S.logoNote ? 'Logo not added' : unmeasured.length ? `${unmeasured.length} size${unmeasured.length === 1 ? '' : 's'} not measured` : inUse.length > 1 ? `${inUse.length} sizes in use` : boxes.untested ? 'Untested size' : c.PROFILES.find((x) => x.id === boxes.id)?.fits || boxes.name, inputBad.length || S.logoNote ? 'bad' : S.pending || notes.left.length || unmeasured.length || boxes.untested ? 'warn' : 'ok');
  $('untestedNote').hidden = !c.TYPES.some((t) => c.typeSize(S, t.id).untested) || !!S.form || !!S.picking;
  paintTypes();
  document.querySelectorAll('#markSeg button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mark === S.markTab)));
  document.querySelectorAll('#frameSeg button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.frame === S.textMark.frame)));
  $('dropWrap').hidden = S.markTab !== 'up' || !!S.logo || !!S.pending;
  $('fileRow').hidden = S.markTab !== 'up' || !S.logo || !!S.pending;
  if (S.logo) $('fileName').textContent = S.logo.sample ? 'woodwerd-sample-logo.png · sample' : `${S.logo.file} · ${S.logo.w} × ${S.logo.h} px`;
  $('replaceLogo').disabled = $('removeLogo').disabled = !!S.tour;
  $('textFields').hidden = S.markTab !== 'text';
  $('iconMarkRow').hidden = S.markTab !== 'icon';
  $('chooseMarkIcon').textContent = S.iconMark ? `Icon: ${ICONS[S.iconMark].name}. Change it` : 'Choose an icon';
  drawPreview($('art1'), $('art1').parentElement.clientWidth, true, size);
  const box = S.boxes[S.sel], nm = String(box?.name || '').toUpperCase() || 'Blank box';
  $('art1Name').textContent = S.form && S.form.w && size.id === S.form.id ? `${nm} at ${size.name}` : `${nm}, at true proportion`;
  const has = c.measured(size), A = size.w - 2 * S.inputs.B, C = size.h - 2 * S.inputs.B;
  $('readout').innerHTML = [['Sticker size', c.dims(size)], ['Artwork', has ? `${+A.toFixed(2)} × ${+C.toFixed(2)}` : 'None yet'], ['Shape', !has ? 'None yet' : A / C >= 2.2 ? 'Strip' : 'Card'], ['Status', size.status]].map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');

  // Prefix: IDs change only when asked, since labels may be printed (BX-R32)
  const pn = $('prefixNote'), off = c.offPrefix(S.boxes, S.prefix), linked = !!S.own && !S.tour;
  pn.textContent = ''; $('prefix').closest('.fields').hidden = linked; paintKinds();
  if (linked) pn.append(strip('', 'Numbers', 'Box numbers come from Tool Ctrl. To start them over, use Reset numbers there, in Record.'));
  else if (S.renum) renumPanel(pn);
  else if (S.undoIds) pn.append(strip('ok', 'Done', `${S.undoN} ID${S.undoN === 1 ? '' : 's'} changed.`, { label: 'Undo', run: () => { S.boxes.forEach((b, i) => { b.id = S.undoIds[i]; }); S.undoIds = null; buildList(); changed(); } }));
  else if (!S.examples && (off || S.startNo > 1)) {
    const next = c.nextId(S.boxes, S.prefix, S.startNo), acts = [];
    if (off) acts.push({ label: `Change all to ${S.prefix}`, run: () => openRenum('prefix') });
    if (S.startNo > 1) acts.push({ label: `Number all from ${S.startNo}`, run: () => openRenum('numbers') });
    pn.append(strip('', 'New boxes only', `The next box will be ${next}. Boxes on this list keep their IDs, so printed labels still match. Printed some already? Set their Quantity to 0.`, ...acts));
  }

  // Area 2
  if (!S.stored && !S.tour) a2.append(strip('warn', 'Not saving', `This browser isn't keeping your list. Export it before you close.${S.gh ? ' Your GitHub repo has the last synced copy, and the token is kept for this visit only.' : ''}`, { label: 'Export backup', run: exportList }));
  // GitHub storage (BX-U24, BX-S23, BX-R152, BX-R165)
  const gh = !!S.gh && !S.tour && !linked;
  linkedLook(linked);
  if (linked) K.notes((x) => a2.append(x), strip);
  else if (!S.tour && K.V.found && S.panel !== 'link') a2.append(strip('', 'Tool Ctrl has your labels', 'It can hold the one list for both apps, and remember what\'s printed. Box Ctrl then prints from it.', { label: 'Use one list for both apps', run: K.openSwitch }));
  const waitsHere = S.boxes.filter((b) => iconMark(b) === 'suggested').length;
  if (!linked && !S.tour && !S.examples && waitsHere) a2.append(strip('', `${waitsHere} suggested icon${waitsHere === 1 ? '' : 's'}`, `Matched from the words on ${waitsHere === 1 ? 'its label' : 'their labels'}. Tap one to change it, or keep ${waitsHere === 1 ? 'it' : 'them all'}.`, { label: waitsHere === 1 ? 'Keep it' : 'Keep all', run: () => { S.boxes.forEach((b) => { if (iconMark(b) === 'suggested') b.iconBy = 'picked'; }); buildList(); changed(); } }));
  $('ghConnect').hidden = !!S.gh; $('ghConnect').disabled = !!S.tour;
  $('ghConnect').setAttribute('aria-expanded', String(S.panel === 'connect'));
  $('ghRow').hidden = !S.gh;
  if (S.gh) { $('ghRepo').textContent = S.gh.repo; $('ghSync').disabled = $('ghTool').disabled = !gh || S.syncState === 'busy'; $('ghTool').setAttribute('aria-expanded', String(S.panel === 'tc')); }
  if (gh && S.syncState === 'error' && S.syncErr) {
    const n = waiting(S.sync?.base, localDoc()), keep = n ? ` Your ${n === 1 ? 'change is kept in this browser and goes' : `${n} changes are kept in this browser and go`} up once it works.` : '';
    a2.append(strip('bad', S.syncErr.title || 'Sync stopped', S.syncErr.text + keep, ...(['auth', 'rights'].includes(S.syncErr.kind) ? [{ label: 'Enter a new token', run: () => openPanel('connect', { retoken: true }) }] : [{ label: 'Try again', run: syncNow }]), { label: 'Disconnect', run: disconnect }));
  }
  if (gh && S.gh.readOnly) a2.append(strip('warn', 'Read only', `This token can read ${S.gh.repo} but not write to it, so changes here don't go to the repo. Give it Contents read and write.`));
  if (gh && S.repoLogo && !S.pending) a2.append(strip('warn', 'Sync paused', "Your repo has a logo this browser hasn't accepted yet. Accept it, or choose another mark here to replace it on GitHub.", { label: 'Review the logo', run: () => { S.pending = { ...S.repoLogo.img, white: false, fromRepo: true }; refresh(); showLogoSpot(); } }));
  if (gh && S.tcChanged && S.panel !== 'tc') a2.append(strip('', "Tool Ctrl's record has changed", "It has changed since you last got boxes. Nothing changes here until you get them.", { label: 'Get boxes', run: getBoxes }));
  if (S.ghNote && S.panel !== 'connect') a2.append(strip('bad', 'Tool Ctrl', S.ghNote));
  if (S.tcUndo) a2.append(strip('ok', 'Updated from Tool Ctrl', 'The list now matches Tool Ctrl\'s record.', { label: 'Undo', run: () => { const u = S.tcUndo; swapBoxes(u.boxes); Object.assign(S, { groups: u.groups, examples: u.examples, tcUndo: null }); buildList(); save(); refresh(); } }));
  if (S.fileNote) a2.append(strip('bad', 'File', S.fileNote));
  if (S.groupNote && !S.tour) a2.append(strip('ok', 'Groups added', S.groupNote));
  if (S.sevUndo) a2.append(strip('ok', 'Done', S.sevUndo.words, { label: 'Undo', run: undoSeveral }));
  $('several').disabled = $('several2').disabled = !!S.tour;
  $('examples').hidden = !S.examples;
  $('catalogHint').hidden = !S.examples || S.panel === 'tools';
  $('exportList').disabled = $('exportCsv').disabled = $('openFile').disabled = !!S.tour;
  $('addCatalog').classList.toggle('hl', !!S.tour && !S.tour.done && TOUR[S.tour.step].target === 'addCatalog');
  const sy = gh ? { ok: ['Synced', ''], busy: ['Saving', 'busy'], offline: [`Offline · ${waiting(S.sync?.base, localDoc())} unsent`, 'warn'], error: ['Needs attention', 'bad'], conflict: ['Needs attention', 'warn'], paused: ['Needs attention', 'warn'], idle: ['Nothing to sync yet', ''] }[S.syncState] : null;
  const a2Base = !S.stored ? 'Not saving' : notes.flagged ? `${notes.flagged} box${notes.flagged === 1 ? '' : 'es'} to check` : `${S.boxes.length} label${S.boxes.length === 1 ? '' : 's'}`;
  const a2Tone = sy?.[1] === 'bad' ? 'bad' : !S.stored || notes.flagged || sy?.[1] === 'warn' ? 'warn' : sy?.[1] === 'busy' ? 'busy' : total ? 'ok' : 'idle';
  if (linked) { const n = K.counts(); state('a2State', K.V.state === 'error' ? 'Not synced' : n.on ? `${n.on} to print` : 'Nothing to print', K.V.state === 'error' ? 'bad' : K.V.state === 'offline' ? 'warn' : K.V.state === 'busy' ? 'busy' : n.on ? 'ok' : 'idle'); }
  else state('a2State', sy ? `${a2Base} · ${sy[0]}` : a2Base, a2Tone);
  $('fill').textContent = `${S.boxes.length} label${S.boxes.length === 1 ? '' : 's'} in the list · ${total ? `${total} to print` : 'none to print'}`;
  if (S.several) paintSeveral();
  drawPreview($('art2'), $('art2').parentElement.clientWidth, false);
  $('art2Name').textContent = `${nm}, as printed`;
  { const z = c.labelSize(S, box), t = c.TYPES.find((x) => x.id === c.labelType(box?.id)); $('art2Size').textContent = `${c.dims(z)} · ${z.name}${c.ownSize(S, box) ? ' · its own size' : p.rows.length > 1 || S.sizes.length ? ` · the size for ${t.name}` : ''}`; }

  // Area 3
  document.querySelectorAll('#routeSeg button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.route === S.route)));
  document.querySelectorAll('#paperSeg button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.paper === S.paper)));
  $('lienePanel').hidden = office; $('officePanel').hidden = !office;
  $('borderOut').textContent = S.inputs.B.toFixed(1);
  const one = p.rows.length === 1 && p.on[0]; // one size: said here, as before
  $('routeSize').textContent = !one ? '' : `${office ? 'Paper card' : 'Sticker'} ${c.dims(one.size)} · ${office ? '' : `${one.cap.n} per sheet · `}${sheets * one.cap.n - total ? `${sheets * one.cap.n - total} open spot${sheets * one.cap.n - total === 1 ? '' : 's'} on ${unit} ${sheets}` : `last ${unit} is full`}`;
  $('officeRead').innerHTML = p.on.map((x) => `<dt>${c.dims(x.size)}</dt><dd>${x.cap.n} per page${x.cap.rot ? ', turned' : ''}</dd>`).join('');
  $('lieneTitle').textContent = p.rows.length > 1 ? 'Liene app settings · the same for every size' : 'Liene app settings';
  printRows(p, office);
  const none = !p.labels, sn = $('sheetNote'), why = !total ? (linked ? 'Turn on at least one label to make a sheet.' : 'Set a quantity on at least one box to make a sheet.') : p.waiting === total ? 'Add a width and height to make a sheet.' : 'Tick at least one size to print.'; sn.hidden = !none; sn.textContent = why;
  const noteCount = notes.flagged + (notes.left.length ? 1 : 0), waits = p.waiting ? ` · ${p.waiting} waiting` : '';
  state('a3State', S.saving ? 'Saving' : c.verdict(p.labels, sheets, p.waiting ? 0 : noteCount, unit) + waits, S.saving ? 'busy' : none && !p.waiting ? 'idle' : noteCount || p.waiting ? 'warn' : 'ok');
  if (linked) { const q = K.question(el, button, strip), sg = K.suggestedNote(strip); if (q) { a3.append(q); state('a3State', 'Waiting for you', 'warn'); } if (sg) a3.append(sg); }
  const go = $('save'); go.disabled = none || S.saving || !!inputBad.length;
  const panelOpen = S.panel || S.pending || S.tour || S.form || S.several || S.renum || (linked && K.waiting());
  go.className = panelOpen ? 'key' : 'key go';
  $('saveText').textContent = S.saving ? 'Saving…' : office ? 'Print' : sheets > 1 ? `Save ${sheets} sheets` : 'Save sheet';
  if (!keepNote && !S.saving) $('saveNote').textContent = none ? (total || linked ? why : 'Set a quantity on a box first.') : office ? "Opens your browser's print dialog." : '';
  led('ledTemplate', inputBad.length || S.logoNote ? 'fault' : S.pending || notes.left.length || unmeasured.length ? 'busy' : 'ok');
  led('ledBoxes', !S.stored || notes.flagged ? 'busy' : total ? 'ok' : '');
  led('ledSheets', S.saving ? 'busy' : none ? '' : 'ok');

  // Tutorial
  $('tourTag').hidden = !S.tour; $('tourBtn').disabled = !!S.tour;
  if (S.tour) (S.tour.done ? a3 : $(TOUR[S.tour.step].area)).prepend(coach());

  fitList();
  clearTimeout(sheetTimer); sheetTimer = setTimeout(renderSheets, 120);
}

// BX-R232: every old and new ID, and what stays as it is, before anything changes
const renumPlan = () => (S.renum === 'prefix' ? c.planPrefix(S.boxes, S.prefix) : c.planNumbers(S.boxes, S.prefix, S.startNo));
function openRenum(kind) { S.renum = kind; refresh(); $('prefixNote').querySelector('button')?.focus({ preventScroll: true }); }
function renumPanel(host) {
  const pl = renumPlan(), moves = S.boxes.map((b, i) => [b.id, pl.next[i], b.name]).filter(([a, b]) => a !== b), p = el('div', 'panel'), tools = el('div', 'tools'), n = moves.length;
  p.setAttribute('role', 'group'); p.setAttribute('aria-label', 'IDs that would change');
  p.append(el('h3', '', S.renum === 'prefix' ? `Change all to ${S.prefix}` : `Number all from ${S.startNo}`), el('p', 'small', `${n} ID${n === 1 ? '' : 's'} would change. Drawer numbers and left or right marks stay. A label you've already printed keeps its old ID, so print a new one for any box here that has one.`));
  if (n) { const box = el('div', 'rnl'); moves.forEach(([a, b, name]) => { const r = el('div', 'rnr'); r.append(el('span', 'mono', a || 'No ID'), el('span', 'small', '→'), el('span', 'mono', b), el('span', 'small', name || 'No name')); box.append(r); }); box.tabIndex = 0; p.append(box); }
  if (pl.left.length) p.append(strip('warn', `${pl.left.length} left alone`, pl.left.slice(0, 6).map((x) => `${x.id}: ${x.why}`).join('. ') + (pl.left.length > 6 ? `, and ${pl.left.length - 6} more` : '') + '.'));
  const go = button('key go', `Change ${n} ID${n === 1 ? '' : 's'}`, () => { const ids = S.boxes.map((b) => b.id); S.renum = ''; S.boxes.forEach((b, i) => { b.id = pl.next[i]; }); buildList(); changed(); S.undoIds = ids; S.undoN = n; refresh(); }); go.disabled = !n;
  tools.append(go, button('key', 'Cancel', () => { S.renum = ''; refresh(); })); p.append(tools); host.append(p);
}
// BX-R222: a kind of box, such as Nanuk, with a size of its own. Only Tool Ctrl's list knows the kind.
function paintKinds() {
  const host = $('kindSizes'), linked = !!S.own && !S.tour; host.hidden = !linked; host.textContent = ''; if (!linked) return;
  const set = S.kindSizes || {}, all = K.kinds(), sizes = c.allSizes(S), pickSize = (value, label, run, first) => { const w = el('span', 'tm gp'), e = el('select'); e.setAttribute('aria-label', label); [...(first ? [['', first]] : []), ...sizes.map((z) => [z.id, `${z.name} · ${c.dims(z)}`])].forEach(([v, t]) => { const o = el('option', '', t); o.value = v; e.append(o); }); e.value = value; e.onchange = () => run(e.value); w.append(e); return w; };
  Object.keys(set).forEach((k) => { const r = el('div', 'stype'), b = el('div', 'stb'); b.append(pickSize(set[k], `Size for ${k}`, (v) => { S.kindSizes = { ...S.kindSizes, [k]: v }; if (!v) delete S.kindSizes[k]; changed(); }, 'Same as Boxes')); r.append(el('span', 'stn', k), b); host.append(r); });
  const left = all.filter((k) => !set[k]); if (!left.length) return;
  const w = el('span', 'tm gp'), e = el('select'); e.setAttribute('aria-label', 'Give a kind of box its own size'); [['', 'Give a kind of box its own size'], ...left.map((k) => [k, k])].forEach(([v, t]) => { const o = el('option', '', t); o.value = v; e.append(o); });
  e.onchange = () => { if (e.value) { S.kindSizes = { ...S.kindSizes, [e.value]: c.typeSizeId(S, 'box') }; changed(); } }; w.append(e); host.append(w);
}

function exportCsv() { download(new Blob([c.writeCsv(S)], { type: 'text/csv;charset=utf-8' }), c.csvName()); }

function exportList() { download(new Blob([JSON.stringify(c.writeList(listOf()), null, 2)], { type: 'application/json' }), c.listName()); }

function syncInputs() {
  $('owner').value = S.owner; $('qr').checked = S.qr !== false; $('prefix').value = S.prefix; $('startNo').value = S.startNo;
  $('textMark').value = S.textMark.text; $('B').value = S.inputs.B; $('G').value = S.inputs.G;
  Object.keys(bad).forEach((k) => { bad[k] = ''; });
  ['B', 'G'].forEach((k) => $(k).classList.remove('bad'));
}

// ---------- labels from Tool Ctrl (BX-R217 to BX-R227) ----------
function ask(title, words, yes) {
  return new Promise((done) => {
    const d = el('dialog', 'ask'), f = el('form'), t = el('div', 'tools'), end = (v) => { d.close(); d.remove(); done(v); }, go = el('button', 'key go', yes); go.type = 'submit'; f.onsubmit = (e) => { e.preventDefault(); end(true); };
    t.append(go, el('span', 'sp'), button('key', 'Cancel', () => end(false))); f.append(el('h2', '', title), el('p', 'small', words), t); d.append(f); d.setAttribute('aria-label', title);
    d.addEventListener('cancel', (e) => { e.preventDefault(); end(false); }); document.body.append(d); d.showModal();
  });
}
// Which controls show: Tool Ctrl's list has switches, and your own list has rows to type in
function linkedLook(on) {
  $('area2').classList.toggle('linked', on);
  $('listTools').hidden = on; $('boxes').hidden = on; $('linkbar').hidden = $('linkList').hidden = !on; $('linkOn').hidden = !!S.tour || S.panel === 'link';
  $('area2').querySelector('.tier-d').textContent = on ? 'Turn labels on or off. What they say is set in Tool Ctrl.' : 'What\'s different on each label: say what\'s in each box';
  document.querySelector('.listhead').hidden = on;
  if (on) { K.drawBar($('linkbar'), el, button, strip); K.drawList($('linkList'), el, button, iconSvg); }
}
// Puts Tool Ctrl's labels where the list was. Your own list waits in S.own, and is what this browser saves.
function showLinked() {
  if (!S.own) return; if (S.tour) return;
  const was = S.boxes[S.sel]; S.boxes = K.boxes(); S.groups = K.groups(); const at = S.boxes.findIndex((b) => b.k === was?.k); S.sel = Math.max(0, at); if (!S.boxes.length) S.boxes = [c.blankBox('')]; S.boxes.forEach((b) => { b.qty ??= 0; });
  if (S.boxes.length === 1 && !S.boxes[0].key) S.boxes[0].qty = 0;
  refresh();
}
const LOOK = () => { const o = c.writeList(listOf()), m = mark(); return JSON.parse(JSON.stringify({ profile: o.profile, custom: o.custom, sizesRev: 1, sizes: S.sizes, sizeFor: S.sizeFor, kindSizes: S.kindSizes || {}, mark: m.sample ? { kind: 'none' } : m, owner: S.owner, qr: S.qr !== false, inputs: S.inputs, route: S.route, paper: S.paper })); };
K.setup({ S, refresh: () => refresh(true), show: showLinked, openPanel: (n, d) => openPanel(n, d), closePanel: () => closePanel(), toolConn: () => toolConn(), exportList: () => exportList(), ask, bandText: c.bandText, sizeWords: (b) => c.dims(c.labelSize(S, b)),
  settings: LOOK,
  takeSettings: (o) => {
    const r = c.readList({ version: 1, boxes: [], groups: S.groups, ...o, prefix: S.prefix }), before = c.docMark(mark());
    Object.assign(S, { ...SIZE_KEYS(r), kindSizes: r.kindSizes || {}, owner: r.owner, qr: r.qr, inputs: r.inputs, route: r.route, paper: r.paper });
    if (!c.same(before, c.docMark(r.mark))) { if (r.mark.kind === 'img' && S.logo?.src !== r.mark.src) S.pending = { ...r.mark, white: false, fromRepo: true }; else applyMark(r.mark); }
    syncInputs(); save(); refresh(true);
  },
  thumb: (b) => { const e = el('canvas', 'lab'), z = c.labelSize(S, b), m = c.measured(z) ? z : { w: 80, h: 52 }, k = 400 / m.w; e.width = 400; e.height = Math.round(m.h * k); e.setAttribute('role', 'img'); e.setAttribute('aria-label', `Label ${b.id} ${b.name}`); drawLabel(e.getContext('2d'), b, 0, 0, k, { ...z, ...m }); return e; },
  holdOwn: () => { S.renum = ''; if (S.several) closeSeveral(); S.own = { boxes: S.boxes, groups: S.groups, sel: S.sel }; clearTimeout(syncTimer); save(); },
  takeOwn: () => { const o = S.own; S.own = null; if (o) Object.assign(S, { boxes: o.boxes, groups: o.groups, sel: Math.min(o.sel || 0, o.boxes.length - 1) }); buildList(); save(); refresh(); showRow(); if (S.gh) syncNow(); } });

// ---------- GitHub storage (BX-R140 to BX-R159) ----------
const GH_KEY = 'boxctrl.github', SYNC_KEY = 'boxctrl.sync', TC_KEY = 'toolctrl.github'; // the token lives here only (BX-R143)
const readJson = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const writeJson = (k, v) => { try { if (v) localStorage.setItem(k, JSON.stringify(v)); else localStorage.removeItem(k); } catch { /* storage off: this visit only (BX-E18) */ } };
const loadConn = () => { const o = readJson(GH_KEY); return o && o.repo && o.token ? o : null; };
const toolConn = () => { const o = readJson(TC_KEY); return o && o.repo && o.token ? o : null; }; // BX-R142: same address, so Tool Ctrl's key is readable here
Object.assign(S, { gh: loadConn(), sync: readJson(SYNC_KEY), syncState: 'off', syncErr: null, conflict: null, repoLogo: null, ghNote: '', tcChanged: false, tcUndo: null });
const api = () => client(S.gh.repo, S.gh.token);
const localDoc = () => { c.withKeys(S.boxes); return c.listDoc(listOf()); };
const logoB64 = () => { const m = mark(); return m.kind === 'img' && !m.sample ? m.src.split(',')[1] : null; };
const accepted = (hash) => (S.sync?.accepted || []).includes(hash);
function acceptLogo(m) { if (!S.sync || m?.kind !== 'img') return; const h = c.logoHash(m.src); S.sync.accepted = [...new Set([...(S.sync.accepted || []), h])].slice(-20); writeJson(SYNC_KEY, S.sync); }

let syncTimer = 0, syncing = false, again = false;
function later(ms = 4000) { if (S.own) return; if (!S.gh || S.tour || S.conflict) return; clearTimeout(syncTimer); syncTimer = setTimeout(syncNow, ms); }
async function syncNow() {
  if (S.own) return;
  if (!S.gh || S.tour || S.conflict || S.panel === 'choice') return;
  if (S.examples) { S.syncState = 'idle'; refresh(true); return; } // the examples never go up (BX-R148)
  // BX-R152: a repo logo waiting on the acknowledgement holds the sync until it's accepted or another mark is chosen
  if (S.repoLogo && c.same(c.docMark(mark()), S.repoLogo.localMark)) { S.syncState = 'paused'; refresh(true); return; }
  S.repoLogo = null;
  if (syncing) { again = true; return; }
  if (!navigator.onLine) { S.syncState = 'offline'; refresh(true); return; }
  syncing = true; S.syncState = 'busy'; refresh(true);
  const snap = localDoc();
  let res;
  if (S.gh.readOnly) {
    const rem = await readRemote(api(), S.gh.repo);
    res = rem.error ? { status: 'error', error: rem.error } : rem.missing ? { status: 'synced', list: snap, base: S.sync?.base, sha: S.sync?.sha } : { status: 'synced', list: rem.doc, base: rem.doc, sha: rem.sha };
  } else res = await syncOnce({ gh: api(), repo: S.gh.repo, local: snap, base: S.sync?.base || null, sha: S.sync?.sha || null, logoB64: logoB64() });
  syncing = false;
  await applySync(res, snap);
  if (again) { again = false; later(500); }
}
async function applySync(res, snap) {
  if (res.status === 'error') { S.syncState = res.error.kind === 'offline' ? 'offline' : 'error'; S.syncErr = res.error; refresh(true); return; }
  if (res.status === 'conflict') { S.conflict = { ...res, picks: res.conflicts.map(() => '') }; S.syncState = 'conflict'; openPanel('conflict'); return; }
  let next = res.list;
  const now = localDoc();
  if (snap && !c.same(snap, now)) next = c.mergeLists(snap, now, res.list).list; // edits made while it ran stay on top
  S.sync = { ...S.sync, repo: S.gh.repo, base: res.base, sha: res.sha, lastSync: new Date().toISOString() };
  writeJson(SYNC_KEY, S.sync);
  S.syncState = 'ok'; S.syncErr = null;
  if (!c.same(next, now)) await fromDoc(next);
  checkToolCtrl();
  refresh(true);
}
// Puts a list from GitHub into this browser. A logo this browser hasn't accepted waits on BX-S18 (BX-R152).
async function fromDoc(d) {
  d = c.withSizes(d, S.examples ? null : localDoc()); // BX-R199
  const before = c.docMark(mark());
  Object.assign(S, { ...SIZE_KEYS(d), owner: d.owner, qr: d.qr, prefix: d.prefix, startNo: d.startNo, extraCols: d.extraCols, groups: d.groups, groupsRev: d.groupsRev, inputs: d.inputs, route: d.route, paper: d.paper, examples: false });
  swapBoxes(d.boxes.length ? d.boxes : [c.blankBox(c.nextId([], d.prefix))]);
  if (S.plan?.index != null) S.plan.index = S.sel;
  if (!c.same(before, d.mark)) {
    if (d.mark.kind !== 'img') applyMark(d.mark);
    else if (S.logo && c.logoHash(S.logo.src) === d.mark.hash) S.markTab = 'up';
    else {
      const f = await api().raw(LOGO_PATH);
      const img = f.b64 ? { kind: 'img', src: `data:image/png;base64,${f.b64}`, file: d.mark.file, w: d.mark.w, h: d.mark.h, origW: d.mark.origW } : null;
      if (img && accepted(c.logoHash(img.src))) { S.logo = img; S.markTab = 'up'; }
      else if (img) { S.repoLogo = { localMark: before, img }; S.pending = { ...img, white: false, fromRepo: true }; S.syncState = 'paused'; }
    }
  }
  syncInputs(); renderPanel(); buildList();
  try { localStorage.setItem(KEY, JSON.stringify({ ...c.writeList(listOf()), examples: false, ui: { markTab: S.markTab, logo: S.logo, textMark: S.textMark, iconMark: S.iconMark } })); S.stored = true; } catch { S.stored = false; }
  if (S.pending) showLogoSpot();
}

async function connect(repo, token) {
  repo = repo.trim(); token = token.trim();
  S.ghNote = repoError(repo) || (!token ? 'Paste the token from GitHub.' : '');
  if (S.ghNote) return renderPanel();
  S.connecting = true; renderPanel();
  const gh = client(repo, token), chk = await gh.check();
  const stop = (msg) => { S.connecting = false; S.ghNote = msg; renderPanel(); refresh(true); };
  if (chk.error) return stop(`${chk.error.title}. ${chk.error.text}`);
  if (!chk.private) return stop('This repo is public. Make it private on GitHub first, since it would hold your logo and owner line.'); // BX-R144
  // A new token for the same repo carries on from the last sync, keeping what waits here
  if (S.sync?.repo === repo && S.sync.base) {
    S.gh = { repo, token, readOnly: !chk.canWrite }; writeJson(GH_KEY, S.gh); S.connecting = false; S.ghNote = ''; S.syncErr = null; closePanel(); return syncNow();
  }
  const rem = await readRemote(gh, repo);
  if (rem.error) return stop(`${rem.error.title || 'That didn\'t work'}. ${rem.error.text}`);
  S.gh = { repo, token, readOnly: !chk.canWrite }; writeJson(GH_KEY, S.gh);
  S.sync = { repo, base: null, sha: null, accepted: S.logo ? [c.logoHash(S.logo.src)] : [] }; writeJson(SYNC_KEY, S.sync);
  S.connecting = false; S.ghNote = ''; S.syncErr = null;
  if (rem.missing) { closePanel(); return syncNow(); }
  // BX-R148: both have a list, so ask which to keep. A browser still on the examples just takes the repo's.
  if (!S.examples && !c.same(localDoc(), rem.doc)) return openPanel('choice', { remote: rem.doc, sha: rem.sha });
  closePanel();
  await applySync({ status: 'synced', list: rem.doc, base: rem.doc, sha: rem.sha }, null);
}
async function disconnect() {
  if (!await ask('Disconnect from GitHub in this browser?', `The token is deleted here. Your list stays here and in ${S.gh.repo}.`, 'Disconnect')) return;
  clearTimeout(syncTimer);
  Object.assign(S, { gh: null, sync: null, syncState: 'off', syncErr: null, conflict: null, repoLogo: null, tcChanged: false });
  if (S.pending?.fromRepo) S.pending = null;
  writeJson(GH_KEY, null); writeJson(SYNC_KEY, null);
  if (['conflict', 'choice', 'tc'].includes(S.panel)) closePanel(); else refresh();
}
addEventListener('online', () => { if (S.gh) syncNow(); });

// BX-S21
function connectPanel(p) {
  p.setAttribute('aria-label', 'Connect to GitHub');
  const tc = toolConn(), retoken = S.plan?.retoken;
  const repo = el('input', 'in m'); repo.value = retoken ? S.gh.repo : ''; repo.placeholder = 'your-name/ctrl-data'; repo.autocomplete = 'off'; repo.spellcheck = false;
  const token = el('input', 'in m'); token.type = 'password'; token.placeholder = 'github_pat_…'; token.autocomplete = 'off';
  const lab = (words, input) => { const l = el('label', 'f'); l.append(el('span', '', words), input); return l; };
  const fields = el('div', 'fields'); fields.append(lab('Data repo, as owner/name', repo), lab('Token', token));
  const guide = el('p', 'small'); guide.append('Use a private repo and a fine-grained token for that one repo, with Contents read and write and nothing else. The token stays in this browser. ');
  const a = el('a', '', 'How to make them, step by step'); a.href = 'https://woodwerd.github.io/github.html'; a.target = '_blank'; a.rel = 'noopener'; guide.append(a);
  p.append(el('h3', '', retoken ? 'Enter a new token' : 'Connect to GitHub'),
    el('p', 'small', 'Keep your list in your own private GitHub repo, so every browser you connect has it. Box Ctrl keeps working without it, and this browser stays the working copy.'));
  if (tc && !retoken) p.append(strip('', 'Tool Ctrl is connected here', 'Use the same repo and token, so both tools keep their files side by side. Disconnecting one leaves the other connected.', { label: `Use Tool Ctrl's repo, ${tc.repo}`, run: () => connect(tc.repo, tc.token) }));
  p.append(fields, guide);
  if (S.ghNote) p.append(strip('bad', 'Not connected', S.ghNote));
  const tools = el('div', 'tools'), go = button('key go', S.connecting ? 'Connecting…' : 'Connect', () => connect(repo.value, token.value));
  go.disabled = !!S.connecting;
  tools.append(go, button('key', 'Cancel', () => { S.ghNote = ''; closePanel(); }));
  p.append(tools);
}
// BX-R148, BX-S21: the repo already has a list
function choicePanel(p) {
  const r = S.plan.remote, here = localDoc(), n = (d) => `${d.boxes.length} box${d.boxes.length === 1 ? '' : 'es'}${d.mark.kind === 'img' ? ' · logo' : ''}`;
  p.setAttribute('role', 'alertdialog'); p.setAttribute('aria-label', 'This repo already has a list');
  const pick = el('div', 'pick2'), opt = (title, words, label, run) => { const o = el('div', 'opt'); o.append(el('b', '', title), el('span', 'small', words), button('key', label, run)); return o; };
  pick.append(opt('Use the repo\'s list', n(r), 'Use the repo\'s list', async () => { const d = S.plan; closePanel(); await applySync({ status: 'synced', list: d.remote, base: d.remote, sha: d.sha }, null); }),
    opt('Replace it with this browser\'s', n(here), 'Replace with this browser\'s', () => { S.sync = { ...S.sync, base: S.plan.remote, sha: S.plan.sha }; writeJson(SYNC_KEY, S.sync); closePanel(); syncNow(); }));
  const tools = el('div', 'tools');
  tools.append(button('key', 'Export backup first', exportList), el('span', 'sp'), button('key', 'Cancel and disconnect', () => { closePanel(); Object.assign(S, { gh: null, sync: null, syncState: 'off' }); writeJson(GH_KEY, null); writeJson(SYNC_KEY, null); refresh(); }));
  const t = el('p', 'small'); t.append('Connected to '); t.append(el('span', 'mono', S.gh.repo)); t.append('. Choose which list to keep. The other is replaced, so export it first if you want a copy.');
  p.append(el('h3', '', 'This repo already has a Box Ctrl list'), t, pick, tools);
}
// BX-S22: both sides changed the same field
const PROFILE_NAME = Object.fromEntries(c.PROFILES.map((x) => [x.id, x.fits]));
const sizeName = (id) => c.sizeById(S.conflict?.merged || S, id)?.name || id;
function shown(cf, v, groups) {
  const f = cf.field;
  if (cf.kind === 'sizeFor') return v ? sizeName(v) : `Same as ${f === 'side' ? 'Drawers' : 'Boxes'}`;
  if (f === 'size') return v ? sizeName(v) : 'Automatic';
  if (f === 'checked') return v ? 'Yes' : 'No';
  if (v == null || v === '') return '(empty)';
  if (f === 'groupId') return (groups.find((g) => g.id === v) || {}).name || v;
  if (f === 'mark') return v.kind === 'img' ? `Logo · ${v.file}` : v.kind === 'text' ? `Text mark · ${v.text}` : v.kind === 'icon' ? `Icon · ${ICONS[v.icon]?.name || v.icon}` : 'None';
  if (f === 'profile') return PROFILE_NAME[v] || 'Custom size';
  if (f === 'custom') return `${v.W} × ${v.H}`;
  if (f === 'inputs') return `Cut border ${v.B} · space ${v.G}`;
  if (f === 'owner') return String(v).split('\n').join(' / ');
  if (f === 'icon') return ICONS[v]?.name || v;
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}
function conflictPanel(p) {
  const cf = S.conflict, n = cf.conflicts.length, left = cf.picks.filter((x) => !x).length;
  p.setAttribute('aria-label', 'Sync conflict');
  p.append(el('h3', '', `${n === 1 ? 'One thing' : `${n} things`} changed on another device too`), el('p', 'small', 'Everything else synced. Choose which value to keep for each. Sync finishes once all are chosen.'));
  const list = el('div', 'cf');
  cf.conflicts.forEach((x, i) => {
    const row = el('div', 'cfr'), v = (who, val) => { const d = el('span', 'cfv'); d.append(el('span', 'small', who), el('b', '', shown(x, val, cf.merged.groups))); return d; };
    const seg = el('div', 'segc'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', `Keep for ${x.label}`);
    [['local', 'This device\'s'], ['remote', 'GitHub\'s']].forEach(([k, words]) => { const b = button('', words, () => { cf.picks[i] = k; renderPanel(); }); b.setAttribute('aria-pressed', String(cf.picks[i] === k)); seg.append(b); });
    row.append(el('span', '', x.label), v('This device', x.local), v('GitHub', x.remote), seg);
    list.append(row);
  });
  const tools = el('div', 'tools'), go = button('key go', 'Finish sync', finishConflict);
  go.disabled = left > 0;
  tools.append(go); if (left) tools.append(el('span', 'small', `${left} left to choose`));
  p.append(list, tools);
}
async function finishConflict() {
  const cf = S.conflict;
  cf.conflicts.forEach((x, i) => c.resolveListConflict(cf.merged, x, cf.picks[i]));
  S.conflict = null; closePanel();
  S.sync = { ...S.sync, base: cf.remote, sha: cf.remoteSha }; writeJson(SYNC_KEY, S.sync);
  await fromDoc(cf.merged); save(); refresh(); syncNow();
}

// ---------- Get boxes from Tool Ctrl (BX-R160 to BX-R167) ----------
async function getBoxes() {
  if (S.panel === 'tc') return closePanel();
  S.ghNote = '';
  const tc = toolConn();
  if (tc && tc.repo !== S.gh.repo) return openPanel('tc', { other: tc }); // BX-R166: never read with Tool Ctrl's token behind the scenes
  const f = await api().read(TOOL_CTRL_PATH);
  if (f.missing) { S.ghNote = `There's no Tool Ctrl record in ${S.gh.repo}.`; return refresh(); }
  if (f.error) { S.ghNote = `${f.error.title}. ${f.error.text}`; return refresh(); }
  const r = readToolCtrl(f.text, S.gh.repo);
  if (r.error) { S.ghNote = r.error; return refresh(); }
  const drawers = !!S.tcDrawers;
  openPanel('tc', { rec: r.record, sha: f.sha, drawers, onlyChanged: false, plan: planToolCtrl(S, r.record, { compartments: drawers, base: S.examples ? [] : S.boxes }) });
}
async function checkToolCtrl() {
  if (S.own) return;
  if (!S.sync?.tcSha || S.tour) return;
  const l = await api().list();
  const sha = l.files?.[TOOL_CTRL_PATH];
  S.tcChanged = !!sha && sha !== S.sync.tcSha; refresh(true);
}
function toolCtrlPanel(p) {
  const d = S.plan;
  p.setAttribute('aria-label', 'Boxes from Tool Ctrl');
  if (d.other) {
    const t = el('p', 'small'); t.append('Tool Ctrl in this browser uses '); t.append(el('span', 'mono', d.other.repo)); t.append('. Box Ctrl uses '); t.append(el('span', 'mono', S.gh.repo)); t.append('. Box Ctrl reads Tool Ctrl\'s record only from its own repo.');
    const tools = el('div', 'tools');
    tools.append(button('key go', `Switch to ${d.other.repo}`, () => { writeJson(GH_KEY, null); writeJson(SYNC_KEY, null); Object.assign(S, { gh: null, sync: null }); connect(d.other.repo, d.other.token); }), button('key', 'Cancel', closePanel));
    p.append(el('h3', '', 'The two tools use different repos'), t, tools);
    return;
  }
  const pl = d.plan, words = (a, w) => `${a} ${w}`;
  p.append(el('h3', '', `From Tool Ctrl: ${words(pl.added.length, 'new')}, ${words(pl.changed.length, 'changed')}, ${words(pl.same, 'unchanged')}`));
  const t = el('p', 'small'); t.append('Read from '); t.append(el('span', 'mono', TOOL_CTRL_PATH)); t.append(' in '); t.append(el('span', 'mono', S.gh.repo)); t.append('. Only IDs, names, kinds, contents, groups and icons come across. Warranty details, locations and notes never do. Nothing changes until you press Update list.');
  const seg = el('div', 'segc'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Rows');
  [[false, 'One per box'], [true, 'One per drawer']].forEach(([v, w]) => { const b = button('', w, () => { S.tcDrawers = v; d.drawers = v; d.plan = planToolCtrl(S, d.rec, { compartments: v, base: S.examples ? [] : S.boxes }); renderPanel(); }); b.setAttribute('aria-pressed', String(d.drawers === v)); seg.append(b); });
  const rows = el('div', 'f'); rows.append(el('span', '', 'Rows'), seg);
  const sum = el('div', 'sumt'), line = (title, words) => { const r = el('div', 'sr'); r.append(el('b', '', title), el('span', '', words)); sum.append(r); };
  const ids = (a) => (a.length > 8 ? `${a.slice(0, 8).join(' · ')} and ${a.length - 8} more` : a.join(' · '));
  if (pl.added.length) line('New', `${ids(pl.added.map((b) => `${b.id} ${b.name}`))}. Added at the end, Quantity 1.`);
  if (pl.changed.length) line('Changed', `${ids(pl.changed.map((x) => `${x.id} ${x.fields.map((f) => ({ c1: 'contents', c2: 'contents' }[f] || f)).filter((f, i, a) => a.indexOf(f) === i).join(' and ')}`))}. Group, icon, quantity and kept columns stay as they are here.`);
  if (pl.notIn.length && !S.examples) line('Not in Tool Ctrl', `${ids(pl.notIn)}. Kept on this list.`);
  if (pl.newGroups.length) line('New groups', pl.newGroups.join(', '));
  if (!sum.childElementCount) line('Nothing new', 'This list already matches Tool Ctrl\'s record.');
  p.append(t, rows, sum);
  pl.overruns.slice(0, 4).forEach((o) => p.append(strip('warn', o.id, `Its items run past two lines, so the first ${o.total - o.left} of ${o.total} are kept on the label.`)));
  pl.skipped.slice(0, 4).forEach((s) => p.append(strip('warn', s.split(': ')[0], s.split(': ')[1])));
  const ck = el('label', 'ck'), box = el('input'); box.type = 'checkbox'; box.checked = d.onlyChanged; box.onchange = () => { d.onlyChanged = box.checked; };
  ck.append(box, el('span', '', 'Set quantity 1 on new and changed boxes, 0 on the rest, so the next set prints only what changed'));
  const tools = el('div', 'tools'), go = button('key go', 'Update list', () => {
    const before = { boxes: JSON.parse(JSON.stringify(S.boxes)), groups: JSON.parse(JSON.stringify(S.groups)), examples: S.examples };
    const r = applyToolCtrl(S.examples ? [] : S.boxes, pl, { onlyChanged: d.onlyChanged });
    swapBoxes(c.withKeys(r.boxes)); Object.assign(S, { groups: r.groups, panel: null, plan: null, tcChanged: false, tcUndo: before });
    S.sync = { ...S.sync, tcSha: d.sha }; writeJson(SYNC_KEY, S.sync);
    renderPanel(); buildList(); changed(); S.tcUndo = before; refresh();
  });
  go.disabled = !pl.added.length && !pl.changed.length && !d.onlyChanged;
  tools.append(go, button('key', 'Cancel', closePanel));
  p.append(ck, tools);
}

// ---------- wiring ----------
buildTypes();
$('addSize').onclick = () => (S.form && !S.form.id ? closeForm() : openForm({}));
$('several').onclick = $('several2').onclick = openSeveral;

const numberField = (id, range, apply) => {
  const f = $(id);
  f.oninput = () => {
    const e = c.rangeError(range, f.value); bad[range.name] = e; f.classList.toggle('bad', !!e);
    if (!e) { apply(parseFloat(f.value)); changed(); } else refresh();
  };
};
numberField('B', c.INPUTS.B, (v) => { S.inputs.B = v; });
numberField('G', c.INPUTS.G, (v) => { S.inputs.G = v; });

document.querySelectorAll('#markSeg button').forEach((b) => { b.onclick = () => { S.markTab = b.dataset.mark; S.logoNote = ''; changed(); }; });
document.querySelectorAll('#frameSeg button').forEach((b) => { b.onclick = () => { S.textMark.frame = b.dataset.frame; changed(); }; });
document.querySelectorAll('#routeSeg button').forEach((b) => { b.onclick = () => { S.route = b.dataset.route; save(); refresh(); }; });
document.querySelectorAll('#paperSeg button').forEach((b) => { b.onclick = () => { S.paper = b.dataset.paper; save(); refresh(); }; });
$('textMark').oninput = () => { S.textMark.text = $('textMark').value; changed(); };
$('qr').onchange = () => { S.qr = $('qr').checked; changed(); };
$('owner').oninput = () => { const v = c.clipOwner($('owner').value); if (v !== $('owner').value) $('owner').value = v; S.owner = v; changed(); };
$('prefix').oninput = () => { S.prefix = $('prefix').value; S.undoIds = null; save(); refresh(); };
$('startNo').oninput = () => {
  const n = c.clampStart($('startNo').value); $('startNo').classList.toggle('bad', !n);
  bad['Start numbering at'] = n ? '' : "Start numbering at can't be that. Enter a whole number from 1 to 99999.";
  if (n) S.startNo = n;
  S.undoIds = null; save(); refresh();
};
$('addCatalog').onclick = () => (S.panel === 'tools' && S.plan?.add ? closePanel() : openPanel('tools', { add: true }));
$('chooseLogo').onclick = $('replaceLogo').onclick = () => $('logoInput').click();
$('removeLogo').onclick = () => { S.logo = null; changed(); };
$('logoInput').onchange = (e) => { openLogo(e.target.files[0]); e.target.value = ''; };
$('chooseMarkIcon').onclick = () => openPanel('icons', { target: 'mark' });
$('add').onclick = () => {
  if (S.boxes.length >= c.MAX_BOXES) return fileError(`The list holds up to ${c.MAX_BOXES} boxes.`);
  const sel = S.boxes[S.sel];
  S.boxes.push(c.blankBox(c.nextId(S.boxes, S.prefix, S.startNo), sel?.groupId ?? c.OTHER)); S.sel = S.boxes.length - 1;
  if (S.panel) { S.panel = null; S.plan = null; renderPanel(); }
  buildList(); showRow(); changed(); remember(); $('listrows').scrollIntoView({ block: 'nearest' }); focusRow(S.sel, 'name');
};
// Less-used buttons sit under More on a narrow screen (BX-R213)
function showMore(open) { $('rest').classList.toggle('open', open); $('more').setAttribute('aria-expanded', String(open)); }
$('more').onclick = (e) => { e.stopPropagation(); showMore(!$('rest').classList.contains('open')); };
addEventListener('click', (e) => { if (!e.target.closest('#rest') || e.target.closest('.key')) showMore(false); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('rest').classList.contains('open')) { showMore(false); $('more').focus(); } });
$('addCatalog2').onclick = () => $('addCatalog').onclick();
$('openGroups').onclick = () => (S.panel === 'groups' ? closePanel() : openPanel('groups'));
$('openFile').onclick = () => $('file').click();
$('file').onchange = (e) => { openFile(e.target.files[0]); e.target.value = ''; };
$('exportList').onclick = exportList;
$('exportCsv').onclick = exportCsv;
$('ghConnect').onclick = () => (S.panel === 'connect' ? closePanel() : openPanel('connect'));
$('ghSync').onclick = () => { S.syncErr = null; syncNow(); };
$('ghTool').onclick = getBoxes;
$('ghOff').onclick = disconnect;
$('linkOn').onclick = () => K.openSwitch();
$('noticesRead').onchange = () => setNotices(true);
$('showNotices').onclick = () => setNotices(false);
showNotices();
$('save').onclick = () => (S.route === 'office' ? printOffice() : saveSheets());
$('tourBtn').onclick = startTour;

const drop = $('drop');
['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); e.stopPropagation(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); e.stopPropagation(); drop.classList.remove('over'); }));
drop.addEventListener('drop', (e) => openLogo(e.dataTransfer.files[0]));
const area = $('area2');
['dragenter', 'dragover'].forEach((t) => area.addEventListener(t, (e) => { e.preventDefault(); area.classList.add('over'); }));
['dragleave', 'drop'].forEach((t) => area.addEventListener(t, (e) => { e.preventDefault(); if (t === 'drop' || !area.contains(e.relatedTarget)) area.classList.remove('over'); }));
area.addEventListener('drop', (e) => openFile(e.dataTransfer.files[0]));
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => refresh(true));
document.querySelectorAll('[data-theme-set]').forEach((b) => b.addEventListener('click', () => refresh(true)));
addEventListener('resize', () => { clearTimeout(sheetTimer); sheetTimer = setTimeout(() => refresh(true), 120); });

restore(); if (S.groupNote) save(); // BX-R179: the update is kept, so it's said once
recall(); syncInputs(); buildList();
if (K.isLinked()) { S.own = { boxes: S.boxes, groups: S.groups, sel: S.sel }; K.derive(); showLinked(); K.sync(); } else { refresh(); showRow(S.sel, 'center'); K.look(); }
if (S.gh) syncNow(); // BX-R149: sync when the app opens
let looked = 0; // Tool Ctrl may have sent more while this page was out of sight
const lookAgain = () => { if (document.visibilityState === 'hidden' || Date.now() - looked < 3000) return; looked = Date.now(); setTimeout(() => { if (S.own) K.sync(); else K.look(); }, 400); };
addEventListener('focus', lookAgain); document.addEventListener('visibilitychange', lookAgain);
K.chan?.addEventListener('message', (e) => { if (e.data?.from !== 'tool-ctrl') return; if (S.own) { if (e.data.synced || K.mode() === 'here') K.later(200); } else if (e.data.synced) K.look(); });
Promise.all(['400 16px Inter', '700 16px Inter'].map((f) => document.fonts.load(f, 'A→↔·'))).then(() => refresh(true)).catch(() => {});
if (location.hash === '#tutorial') { history.replaceState(null, '', location.pathname); startTour(); }
