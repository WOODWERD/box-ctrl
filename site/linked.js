// Labels from Tool Ctrl (BX-R217 to BX-R227). Tool Ctrl's record says what every label says; Box Ctrl turns them on or off,
// prints them, and leaves its answers in a file of its own beside that record. It never writes to the record.
// The rules are here. The page work is below them, and app.js hands in what it shares.
import * as L from './labels.js';
import { client, repoError, TOOL_CTRL_PATH } from './github.js';
import { logoHash } from './core.js';

export const SETTINGS_PATH = 'box-ctrl-settings.json', LOCAL_PRINTS = 'boxctrl.prints';
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null), clone = (v) => JSON.parse(JSON.stringify(v ?? null));

// ---------- rules, with no page in them ----------
export function readRecord(text) {
  let o; try { o = JSON.parse(text); } catch { o = null; }
  if (!o || o.kind !== 'tool-ctrl-record' || !Array.isArray(o.record?.containers)) return { error: 'The Tool Ctrl record there won\'t read. Nothing here changed.' };
  if (o.version > 1) return { error: 'Tool Ctrl\'s record is newer than this Box Ctrl knows. Reload Box Ctrl to get the latest version.' };
  return { record: { compartments: [], items: [], ...o.record } };
}
const nSort = (a, b) => a.localeCompare(b, undefined, { numeric: true });
// The rows Box Ctrl shows: Sent ones on, printed ones off unless you asked for another copy (BX-R218 to BX-R220)
export function rowsOf(rec, { off = [], again = [] } = {}) {
  const out = [], no = new Set(off), yes = new Set(again);
  for (const r of L.labelRows(rec)) {
    if (r.state !== 'Sent' && r.state !== 'Printed') continue;
    const said = L.saidNow(rec, r.key), t = L.targetOf(rec, r.key), sent = r.state === 'Sent', on = sent ? !no.has(r.key) : yes.has(r.key);
    out.push({ key: r.key, sent, on, again: !sent && on, date: r.date || '', said, icon: marks(t), labels: L.rowsFrom(said, { qty: on ? 1 : 0, kindOfBox: t.comp ? '' : t.box.kindOfBox, extra: {} }).map((b) => ({ ...b, k: `${r.key}${b.side}` })) });
  }
  return out.sort((a, b) => Number(b.sent || b.again) - Number(a.sent || a.again) || nSort(a.key, b.key));
}
const marks = (t) => { const l = t.holder.label || {}; return [l.left, l.right].some(Boolean) ? [l.left, l.right].map(L.iconMark) : [L.iconMark(l)]; };
// What a sheet held when it was saved (BX-R227). The same sheet saved twice counts once.
export function addSheets(pending, sheets, at) {
  const keys = (s) => s.labels.map((x) => x.k).sort().join(' '), next = sheets.map((labels) => ({ at, labels })), have = new Set(next.flatMap((s) => s.labels.map((x) => x.k)));
  return { sheets: [...(pending?.sheets || []).filter((s) => !next.some((n) => keys(n) === keys(s)) && !s.labels.every((x) => have.has(x.k))), ...next] };
}
// The answer: every label on a sheet that came out right, and a drawer in two parts only when both did (BX-R224)
export function answer(pending, bad = new Set(), id = () => Math.random().toString(36).slice(2, 12), day = today) {
  const ok = new Map(), no = new Set(), at = new Map();
  for (const s of pending.sheets) for (const x of s.labels) { if (bad.has(x.k)) no.add(x.key); else { ok.set(x.key, [...(ok.get(x.key) || []), x.k]); at.set(x.key, [s.at, x.said]); } }
  const by = new Map();
  for (const [key, ks] of ok) { const [t, said] = at.get(key); if (no.has(key) || new Set(ks).size < said.parts.length) continue; if (!by.has(t)) by.set(t, []); by.get(t).push({ key, said }); }
  return [...by].map(([t, labels]) => ({ id: id(), at: t, date: day(new Date(t)), labels }));
}
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// BX-E32: sheets made before the numbers were reset
export const oldNumbers = (rec, pending) => (pending?.sheets || []).flatMap((s) => s.labels.filter((x) => L.keyAfter(rec, x.key, s.at) !== x.key).map((x) => x.key));
// The settings both devices share: a field changed on one side only takes that side, and this device's wins a tie
export const FIELDS = ['profile', 'custom', 'sizesRev', 'sizes', 'sizeFor', 'kindSizes', 'mark', 'owner', 'qr', 'inputs', 'route', 'paper'];
export function mergeSettings(base, mine, theirs) {
  if (!theirs) return clone(mine);
  const out = {}; for (const f of FIELDS) { const v = same(mine[f], base?.[f]) ? theirs[f] : mine[f]; if (v !== undefined) out[f] = clone(v); } return out;
}

// Tool Ctrl's own store in this browser, read only. Opening it here never creates it.
export function localRecord() {
  return new Promise((ok) => {
    let rq; try { rq = indexedDB.open('tool-ctrl'); } catch { ok(null); return; }
    rq.onupgradeneeded = () => rq.transaction.abort(); rq.onerror = () => ok(null);
    rq.onsuccess = () => {
      const d = rq.result; if (!['containers', 'compartments', 'items', 'meta'].every((s) => d.objectStoreNames.contains(s))) { d.close(); ok(null); return; }
      const tx = d.transaction(['containers', 'compartments', 'items', 'meta']), get = (s, one) => new Promise((r) => { const q = one ? tx.objectStore(s).get(one) : tx.objectStore(s).getAll(); q.onsuccess = () => r(q.result); q.onerror = () => r(null); });
      Promise.all([get('containers'), get('compartments'), get('items'), get('meta', 'meta')]).then(([containers, compartments, items, meta]) => { d.close(); ok(meta && containers ? { containers, compartments: compartments || [], items: items || [], meta } : null); });
    };
  });
}

// ---------- this browser ----------
const KEY = 'boxctrl.linked', PENDING = 'boxctrl.pending', SKIP = 'boxctrl.linkLater';
const load = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const store = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
let A, K = null; // K: { mode, repo, token, rec, recSha, at, queue, prints, setBase, setSha, off, again }
export const V = { rows: [], pending: null, step: '', bad: new Set(), showAll: false, confirm: '', state: 'ok', err: null, found: null, busy: false, form: null, done: '' };
export function setup(app) { A = app; K = load(KEY); V.pending = load(PENDING); }
export const on = () => !!K && !A.S.tour;
export const isLinked = () => !!K;
export const mode = () => K?.mode || '';
// Tool Ctrl in another tab of this browser hears that there's an answer, and we hear that it sent something
export const chan = typeof window !== 'undefined' && 'BroadcastChannel' in window ? new BroadcastChannel('tool-ctrl-record') : null;
const keep = () => store(KEY, K), keepPending = () => store(PENDING, V.pending);
export function derive() {
  if (!K?.rec) { V.rows = []; return; }
  const rec = clone(K.rec); L.applyPrints(rec, [...(K.prints?.prints || []), ...(K.queue || [])]);
  V.rec = rec; V.rows = rowsOf(rec, K);
  const live = new Set(V.rows.map((r) => r.key)), sent = new Set(V.rows.filter((r) => r.sent).map((r) => r.key));
  K.off = (K.off || []).filter((k) => sent.has(k)); K.again = (K.again || []).filter((k) => live.has(k) && !sent.has(k));
}
export const boxes = () => V.rows.flatMap((r) => r.labels);
export const groups = () => L.groupsOf(V.rec || K?.rec);
function redraw() { derive(); keep(); A.show(); }

// ---------- syncing ----------
// A press that's under way is let through before anything is drawn again, or the button it's on would be gone when it ends
let pressed = false;
if (typeof addEventListener === 'function') { addEventListener('pointerdown', () => { pressed = true; }, true); for (const e of ['pointerup', 'pointercancel', 'blur']) addEventListener(e, () => setTimeout(() => { pressed = false; }, 60), true); }
const calm = async () => { for (let i = 0; pressed && i < 40; i++) await new Promise((ok) => setTimeout(ok, 50)); };
let running = false, more = false, timer = 0;
export function later(ms = 3000) { clearTimeout(timer); timer = setTimeout(sync, ms); }
export async function sync() {
  if (!K || A.S.tour) return; if (running) { more = true; return; }
  running = true; await calm(); V.state = 'busy'; A.refresh();
  const err = await (K.mode === 'repo' ? syncRepo() : syncHere());
  await calm(); running = false; if (!K) return;
  V.state = err ? (err.kind === 'offline' ? 'offline' : 'error') : 'ok'; V.err = err || null; if (!err) K.at = new Date().toISOString();
  redraw(); if (more) { more = false; later(300); }
}
async function syncHere() {
  const rec = await localRecord(); if (!rec) return { title: 'Tool Ctrl isn\'t in this browser', text: 'Its record was here before. Open Tool Ctrl in this browser, then sync again.' };
  K.rec = rec;
  let t = null; try { t = localStorage.getItem(LOCAL_PRINTS); } catch { /* storage off */ }
  const doc = L.addPrints((t && L.readPrints(t)) || L.emptyPrints(), K.queue || []);
  if (K.queue?.length) { try { localStorage.setItem(LOCAL_PRINTS, JSON.stringify(doc)); K.queue = []; chan?.postMessage({ from: 'box-ctrl' }); } catch { return { title: 'Not saved', text: 'This browser isn\'t keeping your answer. Leave this page open and try again.' }; } }
  K.prints = doc; return null;
}
async function syncRepo() {
  const api = client(K.repo, K.token), l = await api.list(); if (l.error) return l.error;
  if (!l.files[TOOL_CTRL_PATH]) return { title: 'No Tool Ctrl record', text: `There's no Tool Ctrl record in ${K.repo}. The last copy is still here.` };
  if (l.files[TOOL_CTRL_PATH] !== K.recSha) {
    const f = await api.read(TOOL_CTRL_PATH); if (f.error || f.missing) return f.error || { title: 'No Tool Ctrl record', text: `It went missing from ${K.repo}.` };
    const r = readRecord(f.text); if (r.error) return { title: 'Tool Ctrl\'s record', text: r.error };
    K.rec = r.record; K.recSha = f.sha;
  }
  // answers go up first in, first out, and never over one from another device (BX-R226)
  for (let i = 0; i < 3 && (K.queue?.length || l.files[L.PRINTS_PATH]); i++) {
    const f = await api.read(L.PRINTS_PATH); if (f.error) return f.error;
    const doc = f.missing ? L.emptyPrints() : L.readPrints(f.text); if (!doc) return { title: `${L.PRINTS_PATH} won't read`, text: `Your answers are kept here until it's fixed or removed in ${K.repo}.` };
    K.prints = doc; if (!K.queue?.length) break;
    const going = K.queue.slice(), n = going.reduce((a, e) => a + e.labels.length, 0), next = L.addPrints(doc, going);
    const w = await api.write(L.PRINTS_PATH, JSON.stringify(next, null, 1), f.sha || null, `Box Ctrl: ${n} label${n === 1 ? '' : 's'} printed`);
    if (w.stale) continue; if (w.error) return w.error;
    chan?.postMessage({ from: 'box-ctrl' }); K.prints = next; K.queue = K.queue.filter((e) => !going.includes(e)); break;
  }
  return syncSettings(api, l.files[SETTINGS_PATH]);
}
async function syncSettings(api, sha) {
  let theirs = null;
  if (sha) { const f = await api.read(SETTINGS_PATH); if (f.error) return f.error; try { theirs = JSON.parse(f.text); } catch { return { title: `${SETTINGS_PATH} won't read`, text: `Fix or remove it in ${K.repo}, then sync again.` }; } sha = f.sha; }
  const mine = A.settings(); if (A.S.pending?.fromRepo) mine.mark = clone(K.setBase?.mark ?? theirs?.mark);
  const next = mergeSettings(K.setBase, mine, theirs), pick = (o) => Object.fromEntries(FIELDS.filter((f) => o?.[f] !== undefined).map((f) => [f, o[f]]));
  if (!same(next, mine)) A.takeSettings(next);
  if (!theirs || !same(next, clone(pick(theirs)))) {
    const w = await api.write(SETTINGS_PATH, JSON.stringify({ kind: 'box-ctrl-settings', version: 1, ...next }, null, 1), sha || null, 'Box Ctrl: how labels print');
    if (w.stale) { more = true; return null; } if (w.error) return w.error;
  }
  K.setBase = next; return null;
}

// ---------- switching over, and back (BX-S34) ----------
export async function look() { // is there a Tool Ctrl with labels to offer?
  if (K || load(SKIP)) return; const tc = A.toolConn();
  if (tc) { const f = await client(tc.repo, tc.token).read(TOOL_CTRL_PATH), r = f.text && readRecord(f.text); if (r?.record && L.labelsOn(r.record)) { V.found = { mode: 'repo', ...tc, rec: r.record, sha: f.sha }; A.refresh(); } return; }
  const rec = await localRecord(); if (rec && L.labelsOn(rec)) { V.found = { mode: 'here', rec }; A.refresh(); }
}
export async function openSwitch() {
  V.found = null; V.err = null; const tc = A.toolConn(), f0 = V.form;
  if (tc || f0?.repo) {
    const go = f0?.repo ? f0 : tc, f = await client(go.repo, go.token).read(TOOL_CTRL_PATH), r = f.text ? readRecord(f.text) : null;
    if (r?.record) V.found = { mode: 'repo', repo: go.repo, token: go.token, rec: r.record, sha: f.sha, typed: !!f0?.repo };
    else V.err = f.error || { title: 'No Tool Ctrl record', text: r?.error || `There's no Tool Ctrl record in ${go.repo}.` };
  } else { const rec = await localRecord(); if (rec) V.found = { mode: 'here', rec }; }
  A.openPanel('link', V.found || {});
}
export function panel(p, el, button, strip) {
  const f = V.found, S = A.S, own = S.boxes.length, n = (x, one, many) => `${x} ${x === 1 ? one : many}`, short = (r) => String(r || '').split('/').pop();
  p.setAttribute('aria-label', 'Use one list for both apps');
  p.append(el('h3', '', f?.mode === 'here' ? 'Use one list for both apps' : 'Use one repo for both apps'));
  const tools = el('div', 'tools');
  if (!f) {
    p.append(el('p', 'small', 'Box Ctrl can print straight from Tool Ctrl\'s list. Tell it which repo Tool Ctrl uses.'));
    if (V.err) p.append(strip('bad', V.err.title || 'Not found', V.err.text));
    const repo = el('input', 'in m'), token = el('input', 'in m'), lab = (w, i) => { const x = el('label', 'f'); x.append(el('span', '', w), i); return x; }, row = el('div', 'fields');
    repo.placeholder = 'your-name/tool-ctrl-record'; repo.value = V.form?.repo || ''; token.type = 'password'; token.placeholder = 'github_pat_…'; repo.autocomplete = token.autocomplete = 'off'; row.append(lab('Tool Ctrl\'s repo, as owner/name', repo), lab('Key for it', token));
    tools.append(button('key go', 'Find it', () => { const e = repoError(repo.value.trim()) || (!token.value.trim() ? 'Paste the key from GitHub.' : ''); if (e) { V.err = { title: 'Not yet', text: e }; V.form = { ...V.form, repo: '' }; A.openPanel('link', {}); return; } V.form = { repo: repo.value.trim(), token: token.value.trim() }; openSwitch(); }), button('key', 'Not now', () => { V.form = null; A.closePanel(); }));
    p.append(row, tools); return;
  }
  p.append(el('p', 'small', f.mode === 'here' ? 'Tool Ctrl is in this browser too, and it holds every box. Box Ctrl can print from that list, so there\'s only one to keep right.' : 'Your two apps save to separate places today, so Box Ctrl can\'t see your boxes. This connects it to the record Tool Ctrl already uses.'));
  const two = el('div', 'pick2'), opt = (m, t, ...ws) => { const o = el('div', 'opt'); o.append(el('span', 'micro', m), el('b', f.mode === 'here' ? '' : 'mono', t), ...ws.map((w) => el('span', 'small', w))); return o; };
  const boxesN = f.rec.containers.filter((c) => c.status === 'active').length;
  two.append(opt('Today', S.gh ? short(S.gh.repo) : 'Box Ctrl\'s own list', n(own, 'label, kept as history', 'labels, kept as history'), 'Nothing is deleted from it'), opt('After you switch', f.mode === 'here' ? 'Tool Ctrl\'s list' : short(f.repo), `${n(boxesN, 'box', 'boxes')}, their drawers and their labels`, 'Box Ctrl reads them and saves what printed'));
  p.append(two);
  if (!L.labelsOn(f.rec)) {
    p.append(strip('warn', 'Labels aren\'t on in Tool Ctrl yet', 'Open Tool Ctrl, go to Record, and bring your labels in under Labels. Then come back here.'));
    const a = el('a', 'key', 'Open Tool Ctrl ↗'); a.href = '../tool-ctrl/'; tools.append(a, button('key', 'Look again', openSwitch), button('key', 'Not now', A.closePanel)); p.append(tools); return;
  }
  p.append(strip('ok', 'A backup is saved first', 'Your own list goes in a file, and it stays in this browser too.'));
  if (f.mode === 'repo') p.append(strip('ok', f.typed ? 'The key works' : 'Key found on this device', f.typed ? 'It stays in this browser.' : 'Tool Ctrl\'s key works here too, so there\'s nothing to paste.'));
  tools.append(button('key go', f.mode === 'here' ? 'Switch to Tool Ctrl\'s list' : `Switch to ${short(f.repo)}`, () => {
    if (own && !S.examples) A.exportList();
    A.holdOwn();
    K = { mode: f.mode, repo: f.repo, token: f.token, rec: f.rec, recSha: f.sha || null, at: new Date().toISOString(), queue: [], prints: null, setBase: null, off: [], again: [] };
    V.form = null; V.found = null; A.closePanel(); redraw(); sync();
  }), button('key', 'Not now', () => { store(SKIP, 1); V.found = null; A.closePanel(); }), el('span', 'sp'), el('span', 'small', 'Do this once on each device'));
  p.append(tools);
}
export async function goBack() {
  if (K.queue?.length && !await A.ask('Go back now?', 'Some of your answers haven\'t reached Tool Ctrl yet. Sync first if you can, or they\'re lost.', 'Go back anyway')) return;
  if (V.pending && !await A.ask('Go back to your own list?', 'You haven\'t said if the last sheets printed OK. That question goes away.', 'Go back')) return;
  K = null; V.rows = []; V.pending = null; store(KEY, null); store(PENDING, null); store(SKIP, 1); A.takeOwn();
}

// ---------- the list (BX-S31, BX-S33) ----------
const ago = (at) => { if (!at) return 'not synced yet'; const m = Math.round((Date.now() - new Date(at)) / 60000); return m < 1 ? 'synced just now' : m < 60 ? `synced ${m} minute${m === 1 ? '' : 's'} ago` : m < 1440 ? `synced ${Math.round(m / 60)} hour${Math.round(m / 60) === 1 ? '' : 's'} ago` : `last copy from ${new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`; };
const dateOf = (iso) => { const [y, m, d] = String(iso || '').split('-').map(Number); return y ? new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''; };
const nice = (r) => r.said.parts.map((p) => p.name || 'No name').join(' + ');
export function drawBar(bar, el, button, strip) {
  bar.textContent = '';
  const st = el('span', `led ${V.state === 'ok' ? 'on-ok' : V.state === 'busy' ? 'on-busy' : 'on-fault'}`); st.append(el('i'), el('span', '', 'Labels come from Tool Ctrl'));
  const a = el('a', 'key', 'Open Tool Ctrl ↗'); a.href = '../tool-ctrl/';
  bar.append(st, el('span', 'small', `${K.mode === 'repo' ? `${K.repo.split('/').pop()} · ` : ''}${V.state === 'busy' ? 'syncing' : ago(K.at)}`), el('span', 'sp'), button('key', 'Sync now', sync), a, button('key', 'Go back to my own list', goBack));
  bar.querySelector('button').disabled = V.state === 'busy';
}
export function notes(add, strip) {
  if (V.state === 'offline') add(strip('warn', 'Offline', `You can still print from the last copy, ${ago(K.at)}. ${K.queue?.length ? 'Your answers go up when the connection is back.' : ''}`));
  if (V.state === 'error' && V.err) add(strip('bad', V.err.title || 'Not synced', `${V.err.text}${K.queue?.length ? ' Your answers are kept here until it works.' : ''}`, { label: 'Try again', run: sync }));
  if (V.done) add(strip('ok', 'Tool Ctrl knows', V.done));
}
export function counts() { const sent = V.rows.filter((r) => r.sent), on = V.rows.filter((r) => r.on); return { sent: sent.length, on: on.length, off: sent.length - sent.filter((r) => r.on).length, printed: V.rows.length - sent.length }; }
export function drawList(host, el, button, iconSvg) {
  const y = host.querySelector('.lkrows')?.scrollTop || 0, focus = document.activeElement?.dataset?.lk; host.textContent = '';
  const n = counts(), S = A.S, top = V.rows.filter((r) => r.sent || r.again), done = V.rows.filter((r) => !r.sent && !r.again), cur = S.boxes[S.sel]?.key;
  const head = (t, c) => { const h = el('div', 'lkh'); h.append(el('span', '', t), el('span', 'mono', c)); return h; };
  const flip = (r) => { const k = r.sent ? 'off' : 'again', has = (K[k] || []).includes(r.key); K[k] = has ? K[k].filter((x) => x !== r.key) : [...(K[k] || []), r.key]; V.done = ''; redraw(); };
  const row = (r) => {
    const g = L.groupById(V.rec, r.said.group), p = r.said.parts[0], e = el('div', `lkr${r.on ? '' : ' off'}${r.key === cur ? ' on' : ''}`), sw = el('button', `sw2${r.on ? ' on' : ''}`), t = el('span', 'tile'), w = el('button', 't');
    sw.type = 'button'; sw.setAttribute('role', 'switch'); sw.setAttribute('aria-checked', String(r.on)); sw.setAttribute('aria-label', `Print ${r.key} ${nice(r)}`); sw.dataset.lk = `s${r.key}`; sw.onclick = () => { if (!r.sent && !r.on) { V.confirm = r.key; A.show(); } else flip(r); };
    t.style.background = g.color; t.style.color = A.bandText(g); t.innerHTML = iconSvg(p.icon);
    w.type = 'button'; w.dataset.lk = `t${r.key}`; w.append(el('b', '', nice(r)), el('small', '', [r.said.kind, ...(r.said.parts.length > 1 ? ['left and right labels'] : [p.c1, p.c2])].filter(Boolean).join(' · '))); w.onclick = () => { const i = S.boxes.findIndex((b) => b.key === r.key); if (i >= 0) { S.sel = i; A.show(); } };
    e.append(sw, t, el('span', 'mono', r.key), w, el('span', 'small wh', r.sent ? (r.on ? A.sizeWords(r.labels[0]) : 'Stays Sent') : r.on ? 'Again' : `Printed ${dateOf(r.date)}`));
    if (r.sent || r.on) { const a = el('a', 'lka', 'In Tool Ctrl ↗'); a.href = `../tool-ctrl/#${encodeURIComponent(r.key)}`; a.dataset.lk = `a${r.key}`; e.append(a); } else { const b = button('key', 'Print again', () => { V.confirm = r.key; A.show(); }); b.dataset.lk = `p${r.key}`; e.append(b); }
    return e;
  };
  const list = el('div', 'lkrows'); list.tabIndex = 0; list.setAttribute('role', 'region'); list.setAttribute('aria-label', 'Labels from Tool Ctrl');
  list.append(head('To print', n.sent ? `${n.on} on · ${n.off} off` : '0'));
  if (!top.length) { const d = el('div', 'lke'); d.append(el('b', '', 'Nothing waiting to print'), el('span', 'small', n.printed ? 'Send labels from Tool Ctrl, or print one again below.' : 'In Tool Ctrl, open Needs a label, tick some, and send them here.')); list.append(d); }
  top.forEach((r) => list.append(row(r)));
  if (done.length) {
    list.append(head('Already printed', String(done.length)));
    const shown = V.showAll ? done : done.slice(0, 5); if (V.confirm && !shown.some((r) => r.key === V.confirm)) { const x = done.find((r) => r.key === V.confirm); if (x) shown.push(x); }
    shown.forEach((r) => {
      list.append(row(r)); if (V.confirm !== r.key) return;
      const d = el('div', 'panel lkq'), t = el('div', 'tools'); d.setAttribute('role', 'alertdialog'); d.setAttribute('aria-label', `Print ${nice(r)} again?`);
      const yes = button('key go', 'Print again', () => { V.confirm = ''; flip(r); }); yes.dataset.lk = 'again';
      t.append(yes, button('key', 'Cancel', () => { V.confirm = ''; A.show(); }));
      d.append(el('h3', '', `Print ${nice(r)} again?`), el('p', 'small', `This label was printed on ${dateOf(r.date)} and should be on the box. Print it again if that one is lost or damaged. It's on for this print only, and stays Printed.`), t); list.append(d);
    });
    if (done.length > 5) { const w = el('div', 'tools lkm'); w.append(button('key', V.showAll ? 'Show fewer' : `Show all ${done.length}`, () => { V.showAll = !V.showAll; A.show(); })); list.append(w); }
  }
  host.append(list); list.scrollTop = y;
  if (V.confirm) host.querySelector('[data-lk="again"]')?.focus({ preventScroll: true }); else if (focus) [...host.querySelectorAll('[data-lk]')].find((x) => x.dataset.lk === focus)?.focus({ preventScroll: true });
}

// ---------- Did these print OK? (BX-S32) ----------
// Called when sheets are saved or printed. pages: one list of labels for each sheet.
export function saved(pages) {
  if (!on() || !pages.length) return;
  const at = new Date().toISOString(), said = new Map(V.rows.map((r) => [r.key, r.said]));
  V.pending = addSheets(V.pending, pages.map((p) => p.map((b) => ({ k: b.k, key: b.key, side: b.side, name: b.name, said: said.get(b.key) }))), at);
  V.step = 'ask'; V.bad = new Set(); V.done = ''; keepPending(); A.show();
}
function finish(bad) {
  const es = answer(V.pending, bad), n = es.reduce((a, e) => a + e.labels.length, 0), keys = new Set(V.pending.sheets.flatMap((s) => s.labels.map((x) => x.key))), stay = keys.size - n;
  K.queue = [...(K.queue || []), ...es]; K.again = (K.again || []).filter((k) => !es.some((e) => e.labels.some((x) => x.key === k)));
  V.pending = null; V.step = ''; V.bad = new Set(); keepPending();
  V.done = `${n} label${n === 1 ? ' is' : 's are'} marked Printed.${stay ? ` ${stay} stay${stay === 1 ? 's' : ''} Sent, so you can print ${stay === 1 ? 'it' : 'them'} again.` : ''}`; redraw(); sync();
}
export const waiting = () => on() && !!V.pending;
export function question(el, button, strip) {
  if (!waiting()) return null;
  const P = V.pending, sheets = P.sheets, n = sheets.reduce((a, s) => a + s.labels.length, 0), d = el('div', 'askq'), tools = el('div', 'tools'), last = sheets[sheets.length - 1].at, t = new Date(last), when = `${today(t) === today() ? '' : `${dateOf(today(t))}, `}${t.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
  const old = V.rec ? oldNumbers(V.rec, P) : [];
  d.setAttribute('role', 'group');
  if (old.length && V.step !== 'some') {
    d.append(el('h3', '', 'These sheets have old numbers'), el('p', 'small', `The numbers were reset in Tool Ctrl after you saved ${sheets.length === 1 ? 'this sheet' : `these ${sheets.length} sheets`} at ${when}. Throw ${sheets.length === 1 ? 'it' : 'them'} away and save new ones, unless the labels are already on your boxes.`));
    tools.append(button('key go', 'Make new ones', () => { V.pending = null; V.step = ''; keepPending(); A.show(); }), button('key', 'They\'re already on the boxes', () => finish(new Set()))); d.append(tools); return d;
  }
  if (V.step !== 'some') {
    d.append(el('h3', '', 'Did these print OK?'), el('p', 'small', `${sheets.length} sheet${sheets.length === 1 ? '' : 's'} with ${n} label${n === 1 ? '' : 's'}, saved at ${when}. ${V.step === 'later' ? 'Answer when you\'ve looked them over.' : 'Look them over, then tell Tool Ctrl.'}`));
    tools.append(button('key go', 'All printed', () => finish(new Set())), button('key', 'Some didn\'t', () => { V.step = 'some'; V.bad = new Set(); A.show(); }), button('key', 'Not yet', () => { V.step = 'later'; A.show(); }), el('span', 'sp'), el('span', 'small', 'This stays here until you answer, even if you close the page.'));
    d.append(tools); return d;
  }
  const grid = el('div', 'shs');
  sheets.forEach((s, i) => {
    const allBad = s.labels.every((x) => V.bad.has(x.k)), c = el('div', `sh1${allBad ? ' no' : ''}`);
    const tick = (label, isOn, set) => { const l = el('label'), b = el('input'); b.type = 'checkbox'; b.checked = isOn; b.onchange = () => { set(b.checked); A.show(); }; l.append(b, label); return l; };
    c.append(tick(el('b', '', `Sheet ${i + 1} of ${sheets.length}`), !allBad, (v) => s.labels.forEach((x) => { if (v) V.bad.delete(x.k); else V.bad.add(x.k); })));
    s.labels.forEach((x) => { const b = { ...L.rowsFrom(x.said).find((r) => r.side === x.side), kindOfBox: V.rows.find((r) => r.key === x.key)?.labels[0]?.kindOfBox }; c.append(A.thumb(b), tick(el('span', '', x.name + (x.side ? ` ${x.side}` : '')), !V.bad.has(x.k), (v) => { if (v) V.bad.delete(x.k); else V.bad.add(x.k); })); });
    grid.append(c);
  });
  const good = answer(P, V.bad).reduce((a, e) => a + e.labels.length, 0), stay = new Set(sheets.flatMap((s) => s.labels.map((x) => x.key))).size - good, go = button('key go', good ? `Mark ${good} printed` : 'None printed', () => finish(V.bad));
  tools.append(go, button('key', 'Back', () => { V.step = 'ask'; A.show(); }), el('span', 'sp'), el('span', 'small', stay ? `${stay} label${stay === 1 ? ' stays' : 's stay'} Sent` : ''));
  d.append(el('h3', '', 'Which ones didn\'t print right?'), el('p', 'small', 'Untick a whole sheet, or just one label. Those stay Sent, so you can print them again.'), grid, tools); return d;
}
export function suggestedNote(strip) {
  const list = V.rows.filter((r) => r.on && r.icon.includes('suggested')); if (!list.length) return null;
  const names = list.slice(0, 3).map(nice).join(', ');
  return strip('warn', `${list.length} icon${list.length === 1 ? '' : 's'} you haven't checked`, `${names}${list.length > 3 ? ` and ${list.length - 3} more` : ''} ${list.length === 1 ? 'prints' : 'print'} with a Suggested icon. Keep ${list.length === 1 ? 'it' : 'them'} or change ${list.length === 1 ? 'it' : 'them'} in Tool Ctrl.`);
}
export const kinds = () => [...new Set((K?.rec?.containers || []).filter((c) => c.status === 'active').map((c) => c.kindOfBox).filter(Boolean))].sort();
export const logoKey = (m) => (m?.kind === 'img' && m.src ? logoHash(m.src) : '');
