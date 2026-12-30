// Label sizes (BX-R180 to BX-R205, BX-R215): BX-A142 to BX-A154. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../site/core.js';
import { planToolCtrl, applyToolCtrl } from '../site/toolctrl.js';

const clone = (x) => JSON.parse(JSON.stringify(x));
const em = (t) => t.length * 0.6;
const box = (id, o = {}) => ({ id, name: `NAME ${id}`, kind: 'Router', c1: 'Router', c2: 'Collets', groupId: 'power', icon: 'router', qty: 1, extra: {}, ...o });
// 7 boxes, 3 drawers and one drawer that prints as a left and a right label
const list = () => c.withKeys([...[1, 2, 3, 4, 5, 6, 7].map((n) => box(`WW-00${n}`)), box('WW-007-D1', { qty: 0 }), box('WW-007-D2', { qty: 0, name: 'HEX KEY | CHISELS' }), box('WW-007-D2 <', { qty: 0 }), box('WW-007-D2 >', { qty: 0 }), box('WW-007-D3', { qty: 0 })]);
const state = (o = {}) => ({ ...c.startSizes(), custom: { W: 120, H: 25 }, groups: c.startGroups(), groupsRev: c.GROUPS_REV, prefix: 'WW-', startNo: 1, extraCols: [], owner: 'PROPERTY OF SAMPLE SHOP', qr: true, mark: { kind: 'none' }, inputs: { B: 1, G: 1.9 }, route: 'liene', paper: 'letter', boxes: list(), ...o });
const size = (id, w, h, name = id) => ({ id, name, w, h, checked: false });
const on = (s) => ({ ...s, sizesRev: c.sizesInUse(s) ? 1 : s.sizesRev || 0 });
const doc = (s) => c.listDoc(on(s));
const byId = (s, id) => s.boxes.find((b) => b.id === id);
const dims = (s, id) => c.dims(c.labelSize(s, byId(s, id)));

test('BX-R183 the type comes from the ID', () => {
  assert.deepEqual(['WW-016', 'WW-016-D2', 'WW-016-T1', 'WW-016-B12', 'WW-016-D2 <', 'WW-016-D2>', 'ww-016-d2 >', 'WW-P002', 'BOX-B1', 'VAN-D', '', null].map(c.labelType),
    ['box', 'drawer', 'drawer', 'drawer', 'side', 'side', 'side', 'box', 'box', 'box', 'box', 'box']);
});

test('BX-A142 a list from before sizes prints as it did, and its file is the same as before', () => {
  const old = { ...c.writeList({ ...state(), sizeFor: undefined, profile: 'sys-standard', custom: { W: 120, H: 25 } }) }, r = c.readList(clone(old)), p = c.printPlan(r);
  assert.deepEqual([p.labels, p.sheets, p.rows.length, c.dims(p.rows[0].size)], [7, 3, 1, '80 × 52']);
  assert.deepEqual(p.rows[0].pages, c.pages(c.labelList(r.boxes), 3));
  delete r.groupsAdded; const back = c.writeList(r);
  assert.ok(c.same({ ...back, boxes: back.boxes }, { ...old }), 'no size fields until a size is used');
  assert.equal('sizesRev' in back, false);
});

test('BX-R197 a custom size becomes a saved size, the same one on every device', () => {
  const old = (profile, custom) => c.readList({ ...c.writeList({ ...state(), sizeFor: undefined, profile, custom }) });
  const a = old('custom', { W: 75, H: 40 }), b = old('sys-standard', { W: 75, H: 40 });
  assert.deepEqual([a.sizes, a.sizeFor.box], [[{ id: 'c75x40', name: 'My custom size', w: 75, h: 40, checked: false }], 'c75x40']);
  assert.deepEqual([b.sizes, b.sizeFor.box], [a.sizes, 'sys-standard']);
  assert.equal(old('sys-s', { W: 120, H: 25 }).sizes.length, 0, 'the untouched starting numbers are not a size');
});

test('BX-A143 a size for drawers moves drawers and sides, and no box', () => {
  const s = state({ sizes: [size('d', 120, 25)] }); s.sizeFor.drawer = 'd';
  assert.deepEqual(['WW-007', 'WW-007-D1', 'WW-007-D2 <', 'WW-007-D2 >'].map((i) => dims(s, i)), ['80 × 52', '120 × 25', '120 × 25', '120 × 25']);
  s.boxes.push(box('WW-009-D1')); assert.equal(dims(s, 'WW-009-D1'), '120 × 25', 'a later drawer takes it too');
});

test('BX-A144 a size for drawer sides then moves only the sides', () => {
  const s = state({ sizes: [size('d', 120, 25), size('e', 60, 25)] }); s.sizeFor = { box: 'sys-standard', drawer: 'd', side: 'e' };
  assert.deepEqual(['WW-007', 'WW-007-D1', 'WW-007-D2 <', 'WW-007-D2 >'].map((i) => dims(s, i)), ['80 × 52', '120 × 25', '60 × 25', '60 × 25']);
});

test('BX-A145 a label keeps its own size when its type changes, and Automatic returns it', () => {
  const s = state({ sizes: [size('d', 120, 25)] }), b = byId(s, 'WW-007-D1');
  b.size = 'sys-s'; s.sizeFor.drawer = 'd'; assert.equal(dims(s, 'WW-007-D1'), '54 × 35');
  b.id = 'WW-020'; assert.equal(c.dims(c.labelSize(s, b)), '54 × 35', 'BX-E29 its own size stays when the ID changes');
  delete b.size; assert.equal(c.dims(c.labelSize(s, b)), '80 × 52'); b.id = 'WW-020-D1'; assert.equal(c.dims(c.labelSize(s, b)), '120 × 25', 'BX-E29 an automatic one follows the new type');
});

test('BX-A146 no sheet holds two sizes, and the count is the sum for each size', () => {
  const s = state({ sizes: [size('d', 120, 25)] }); s.sizeFor.drawer = 'd'; s.boxes.forEach((b) => { b.qty = 1; }); byId(s, 'WW-002').size = 'sys-s';
  for (const route of ['liene', 'office']) {
    const p = c.printPlan(s, { route });
    assert.deepEqual(p.rows.map((r) => [r.title, r.count]), [['Boxes', 6], ['Drawers and Drawer sides', 5], ['Systainer³ S card', 1]], 'boxes, drawers, sides, then the rest');
    for (const r of p.rows) for (const page of r.pages) for (const b of page) assert.equal(c.dims(c.labelSize(s, b)), c.dims(r.size));
    assert.equal(p.sheets, p.rows.reduce((n, r) => n + Math.ceil(r.count / r.cap.n), 0));
  }
  assert.deepEqual(c.printPlan(s).rows[0].labels.map((b) => b.id), ['WW-001', 'WW-003', 'WW-004', 'WW-005', 'WW-006', 'WW-007'], 'list order within a size');
});

test('BX-A147 two sizes with the same width and height share sheets', () => {
  const s = state({ sizes: [size('n', 80, 52, 'Nanuk case')] }); byId(s, 'WW-002').size = 'n';
  const p = c.printPlan(s); assert.deepEqual([p.rows.length, p.sheets, p.rows[0].title], [1, 3, 'Boxes and Nanuk case']);
  assert.equal(p.rows[0].labels[1].id, 'WW-002', 'and keep their place in the list');
});

test('BX-A148 an unticked size stays out, and no quantity changes', () => {
  const s = state(); byId(s, 'WW-002').size = 'sys-s'; const was = clone(s.boxes), p = c.printPlan(s, { off: new Set(['54x35']) });
  assert.deepEqual([p.labels, p.on.length, p.rows.length], [6, 1, 2]); assert.deepEqual(s.boxes, was);
  assert.equal(c.printPlan(s, { off: new Set(['54x35', '80x52']) }).labels, 0, 'BX-E26');
});

test('BX-A149 labels wait for a size with no dimensions, and the rest print', () => {
  const s = state({ sizes: [size('n', null, null, 'Nanuk case')] }); byId(s, 'WW-001').size = 'n'; byId(s, 'WW-002').size = 'n';
  const p = c.printPlan(s); assert.deepEqual([p.labels, p.sheets, p.waiting, p.wait[0].title], [5, 2, 2, 'Nanuk case']);
  s.sizes[0].w = 100; s.sizes[0].h = 60; assert.equal(c.printPlan(s).waiting, 0, 'both follow once it has them');
});

test('BX-A150 sizes survive the spreadsheet, an unknown name is noted, and a Size column of yours is kept', () => {
  const s = state({ sizes: [size('n', 100, 60, 'Nanuk case')], extraCols: ['Size'] }); byId(s, 'WW-001').size = 'n'; byId(s, 'WW-002').size = 'sys-s'; byId(s, 'WW-003').extra = { Size: 'large' };
  const read = c.readTable(c.parseCsv(c.writeCsv(s))), plan = c.planImport(s, read, []);
  assert.deepEqual(plan.boxes.map((b) => b.size || ''), s.boxes.map((b) => b.size || '')); assert.deepEqual([plan.kept, plan.boxes[2].extra.Size, plan.sizeNotes], [['Size'], 'large', []]);
  const odd = c.planImport(s, c.readTable([['Name', 'Label size'], ['A', 'Moon'], ['B', 'nanuk CASE'], ['C', '']]), []);
  assert.deepEqual(odd.boxes.map((b) => b.size), [undefined, 'n', undefined]); assert.deepEqual(odd.sizeNotes, ["Row 2: no label size called Moon, so it's automatic."]);
});

test('BX-A151 Get boxes keeps a size given by hand, and a new drawer takes the drawers size', () => {
  const s = state({ sizes: [size('d', 120, 25)] }); s.sizeFor.drawer = 'd'; byId(s, 'WW-001').size = 'sys-s';
  const rec = { containers: [{ id: 'WW-001', name: 'NEW NAME', kind: 'Router', status: 'active' }, { id: 'WW-030', name: 'SORTAINER', kind: 'Drawers', status: 'active' }], compartments: [{ id: 'WW-030-D1', containerId: 'WW-030', type: 'D', n: 1, name: 'BITS' }], items: [] };
  const plan = planToolCtrl(s, rec, { compartments: true }), next = { ...s, ...applyToolCtrl(s.boxes, plan) };
  assert.deepEqual([byId(next, 'WW-001').name, dims(next, 'WW-001'), dims(next, 'WW-030-D1')], ['NEW NAME', '54 × 35', '120 × 25']);
});

test('BX-A152 a copy saved by an older version removes no sizes', () => {
  const s = state({ sizes: [size('n', 100, 60, 'Nanuk case')] }); s.sizeFor.drawer = 'n'; byId(s, 'WW-001').size = 'n';
  const base = doc(s), local = clone(base), strip = (d) => { const o = clone(d); delete o.sizesRev; delete o.sizes; delete o.sizeFor; o.boxes.forEach((b) => delete b.size); return o; };
  const old = strip(base); old.boxes[2].name = 'CHANGED THERE'; old.boxes.pop();
  const m = c.mergeLists(base, local, c.readDoc(old));
  assert.equal(m.conflicts.length, 0); assert.deepEqual([m.list.sizes, m.list.sizeFor, m.list.boxes[0].size, m.list.boxes[2].name, m.list.boxes.length], [base.sizes, base.sizeFor, 'n', 'CHANGED THERE', 11]);
  const moved = strip(base); moved.profile = 'sys-s'; assert.equal(c.mergeLists(base, local, c.readDoc(moved)).list.sizeFor.box, 'sys-s', 'a box size changed there still counts');
  const typed = strip(base); typed.profile = 'custom'; typed.custom = { W: 70, H: 45 }; const t = c.mergeLists(base, local, c.readDoc(typed)).list;
  assert.deepEqual([t.sizeFor.box, t.sizes.length, t.profile, t.custom], ['c70x45', 2, 'custom', { W: 70, H: 45 }]);
});

test('BX-R199 the Boxes size is also written the old way', () => {
  const s = state({ sizes: [size('n', 100, 60), size('e', null, null)] });
  s.sizeFor.box = 'n'; assert.deepEqual([doc(s).profile, doc(s).custom], ['custom', { W: 100, H: 60 }]);
  s.sizeFor.box = 'sys-s'; assert.equal(doc(s).profile, 'sys-s'); s.sizeFor.box = 'e'; assert.equal(doc(s).profile, 'sys-standard');
});

test('BX-R198 sizes survive a backup, and a label at a size it can\'t read goes back to automatic', () => {
  const s = state({ sizes: [size('n', 100, 60, 'Nanuk case')] }); s.sizeFor.side = 'n'; byId(s, 'WW-001').size = 'n';
  const r = c.readList(clone(c.writeList(on(s)))); assert.deepEqual([r.sizes, r.sizeFor, r.boxes[0].size, r.sizesLost], [s.sizes, s.sizeFor, 'n', 0]);
  const bad = clone(c.writeList(on(s))); bad.sizes[0].id = 'gone'; const b = c.readList(bad); assert.deepEqual([b.boxes[0].size, b.sizesLost, b.sizeFor.side], [undefined, 1, ''], 'BX-E30');
});

test('BX-R200 two devices change the same size, and the choice is asked by name', () => {
  const s = state({ sizes: [size('n', 100, 60, 'Nanuk case')] }), base = doc(s), a = clone(base), b = clone(base);
  a.sizes[0].w = 110; b.sizes[0].w = 120; a.sizeFor.drawer = 'n'; b.sizeFor.drawer = 'sys-s'; b.boxes[1].size = 'n';
  const m = c.mergeLists(base, a, b); assert.deepEqual(m.conflicts.map((x) => x.label), ['Nanuk case size · Width', 'Size for drawers']);
  m.conflicts.forEach((x) => c.resolveListConflict(m.list, x, 'remote')); assert.deepEqual([m.list.sizes[0].w, m.list.sizeFor.drawer, m.list.boxes[1].size], [120, 'sys-s', 'n']);
  const gone = clone(base); gone.sizes = []; const kept = clone(base); kept.boxes[0].size = 'n'; const g = c.mergeLists(base, kept, gone).list;
  assert.deepEqual([g.sizes.length, g.boxes[0].size], [0, undefined], 'a size removed there leaves no label pointing at it');
});

test('BX-A153 removing a size returns its labels to automatic, and the Boxes size stays', () => {
  const s = state({ sizes: [size('n', 100, 60), size('m', 90, 50)] }); s.sizeFor = { box: 'm', drawer: 'n', side: '' }; byId(s, 'WW-001').size = 'n'; const was = clone(s);
  assert.equal(c.removeSize(s, 'm'), -1); assert.equal(c.removeSize(s, 'n'), 6); assert.deepEqual([dims(s, 'WW-001'), dims(s, 'WW-007-D1'), s.sizes.length], ['90 × 50', '90 × 50', 1]);
  Object.assign(s, was); assert.equal(dims(s, 'WW-001'), '100 × 60', 'Undo puts them back');
});

test('BX-A154 BX-A161 change several, and Select all leaves out a drawer that prints as left and right', () => {
  const s = state(), shown = s.boxes.filter((b) => c.labelType(b.id) !== 'box'), { pick, left } = c.selectAll(s.boxes, shown);
  assert.deepEqual([pick.map((b) => b.id), left.map((b) => b.id)], [['WW-007-D1', 'WW-007-D2 <', 'WW-007-D2 >', 'WW-007-D3'], ['WW-007-D2']]);
  const was = clone(s.boxes), keys = new Set(pick.map((b) => b.k));
  assert.equal(c.changeSeveral(s.boxes, keys, { qty: 1 }), 4); assert.equal(c.printPlan(s).labels, 11);
  assert.equal(c.changeSeveral(s.boxes, keys, { size: 'sys-s' }), 4); assert.equal(c.changeSeveral(s.boxes, keys, { size: 'sys-s' }), 0, 'nothing left to change');
  assert.equal(c.changeSeveral(s.boxes, keys, { size: '' }), 4); s.boxes = was; assert.equal(c.printPlan(s).labels, 7);
});

test('BX-R189 a size says what it leaves off before it is chosen', () => {
  const s = state(), says = (id) => c.sizeShows(s, c.sizeById(s, id), em);
  assert.equal(says('sys-standard'), 'Shows everything'); assert.match(says('packout-m'), /^Leaves off contents and the owner line/); assert.match(c.sizeShows(s, { w: 75, h: 40 }, em), /^Leaves off the QR code/);
  assert.match(c.sizeShows(s, { w: null, h: null }, em), /wait/);
});

test('BX-R181 size names are short and not used twice', () => {
  const s = state({ sizes: [size('n', 100, 60, 'Nanuk case')] });
  assert.match(c.sizeNameError(s, ' '), /needs a name/); assert.match(c.sizeNameError(s, 'nanuk CASE'), /already/); assert.match(c.sizeNameError(s, 'Systainer standard card'), /already/); assert.equal(c.sizeNameError(s, 'Nanuk case', 'n'), ''); assert.match(c.sizeNameError(s, 'x'.repeat(25)), /24/);
});

test('BX-R195 sheet names carry the size', () => assert.equal(c.sheetName(0, 27, new Date(2026, 11, 29), '80x52'), 'box-labels-90x170-2026-12-29-80x52-sheet-1-of-27.png'));

test('an edit after a sync never reaches the synced copy, so it still goes up', () => {
  const s = state({ sizes: [size('n', 100, 60)] }), base = doc(s);
  s.groups[0].color = '#123456'; s.sizes[0].w = 90; s.sizeFor.drawer = 'n'; s.inputs.B = 2;
  assert.ok(base.groups[0].color !== '#123456' && base.sizes[0].w === 100 && base.sizeFor.drawer === '' && base.inputs.B === 1);
});
