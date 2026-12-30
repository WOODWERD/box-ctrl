// Labels from Tool Ctrl, and the answer that goes back (BX-R217 to BX-R227, BX-E31, BX-E32)
import test from 'node:test'; import assert from 'node:assert/strict';
import { rowsOf, addSheets, answer, oldNumbers, mergeSettings, readRecord } from '../site/linked.js';
import * as L from '../site/labels.js';
const rec = () => ({ meta: { prefix: 'WW', counters: { WW: 3 }, labels: L.startLabels() }, items: [],
  containers: [1, 2, 3].map((n) => ({ id: `WW-00${n}`, prefix: 'WW', n, name: `BOX ${n}`, kind: 'Kit', kindOfBox: n === 3 ? 'Nanuk' : 'Systainer', status: 'active' })),
  compartments: [{ id: 'WW-002-D1', containerId: 'WW-002', type: 'D', n: 1, name: 'LEFT | RIGHT' }] });
const T = (n) => `2026-12-30T10:0${n}:00.000Z`;
const sheet = (rows) => rows.flatMap((r) => r.labels.map((b) => ({ k: b.k, key: b.key, side: b.side, name: b.name, said: r.said })));
test('BX-R218 only Sent labels are listed to print, all on, and an off one stays Sent', () => {
  const r = rec(); L.sendLabels(r, ['WW-001', 'WW-002-D1'], T(1));
  const rows = rowsOf(r); assert.deepEqual(rows.map((x) => [x.key, x.on, x.labels.length]), [['WW-001', true, 1], ['WW-002-D1', true, 2]]);
  const off = rowsOf(r, { off: ['WW-001'] }); assert.equal(off[0].labels[0].qty, 0); assert.equal(off[0].sent, true);
});
test('BX-R223 to BX-R227 the answer carries what the sheet said, and Tool Ctrl takes it in', () => {
  const r = rec(); L.sendLabels(r, ['WW-001', 'WW-002-D1'], T(1));
  const p = addSheets(null, [sheet(rowsOf(r))], T(2));
  r.containers[0].name = 'RENAMED'; // after the sheet was saved
  const e = answer(p); assert.equal(e.length, 1); assert.equal(e[0].labels.length, 2);
  L.applyPrints(r, e); assert.equal(L.statusOf(r, 'WW-001').state, 'Changed'); assert.equal(L.statusOf(r, 'WW-002-D1').state, 'Printed');
});
test('BX-R224 a drawer in two parts is printed only when both came out', () => {
  const r = rec(); L.sendLabels(r, ['WW-001', 'WW-002-D1'], T(1));
  const p = addSheets(null, [sheet(rowsOf(r))], T(2)), e = answer(p, new Set(['WW-002-D1>'])); assert.deepEqual(e[0].labels.map((x) => x.key), ['WW-001']);
  assert.deepEqual(answer(p, new Set(p.sheets[0].labels.map((x) => x.k))), []);
});
test('one half of a drawer on its own sheet waits for the other', () => {
  const r = rec(); L.sendLabels(r, ['WW-002-D1'], T(1)); const [a, b] = sheet(rowsOf(r));
  assert.deepEqual(answer(addSheets(null, [[a]], T(2))), []); assert.equal(answer(addSheets(addSheets(null, [[a]], T(2)), [[b]], T(3))).flatMap((x) => x.labels).length, 1);
});
test('saving the same sheet twice asks about it once', () => {
  const r = rec(); L.sendLabels(r, ['WW-001', 'WW-003'], T(1)); const s = sheet(rowsOf(r));
  const p = addSheets(addSheets(null, [s], T(2)), [s], T(3)); assert.equal(p.sheets.length, 1); assert.equal(p.sheets[0].at, T(3));
});
test('BX-R220 a second copy is on for one print and stays Printed', () => {
  const r = rec(); L.setStatus(r, ['WW-001'], 'Printed', { now: T(1), date: '2026-12-30' });
  assert.equal(rowsOf(r)[0].on, false); const x = rowsOf(r, { again: ['WW-001'] })[0]; assert.ok(x.on && x.again && !x.sent);
  L.applyPrints(r, answer(addSheets(null, [sheet([x])], T(3)))); assert.equal(L.statusOf(r, 'WW-001').state, 'Printed');
});
test('BX-E32 sheets saved before a reset are called out, and an answer still finds the right box', () => {
  const r = rec(); L.sendLabels(r, ['WW-003'], T(1)); const p = addSheets(null, [sheet(rowsOf(r))], T(2)); assert.deepEqual(oldNumbers(r, p), []);
  r.containers[2].id = 'WW-001'; r.containers[0].id = 'WW-003'; r.meta.renumbers = [{ at: T(3), map: [['WW-001', 'WW-003'], ['WW-003', 'WW-001']] }];
  assert.deepEqual(oldNumbers(r, p), ['WW-003']); L.applyPrints(r, answer(p)); assert.equal(L.statusOf(r, 'WW-001').state, 'Changed'); assert.ok(L.statusOf(r, 'WW-001').diff.includes('number'));
});
test('settings from two devices keep both changes', () => {
  const base = { owner: 'A', qr: true, paper: 'letter' }; assert.deepEqual(mergeSettings(base, { ...base, owner: 'B' }, { ...base, paper: 'a4' }), { owner: 'B', qr: true, paper: 'a4' });
});
test('a file that isn\'t a Tool Ctrl record is refused in plain words', () => { assert.ok(readRecord('nope').error); assert.ok(readRecord('{"kind":"x"}').error); assert.match(readRecord(JSON.stringify({ kind: 'tool-ctrl-record', version: 2, record: { containers: [] } })).error, /newer/); });
test('BX-R226 Box Ctrl never writes Tool Ctrl\'s record', async () => { const t = await (await import('node:fs/promises')).readFile(new URL('../site/linked.js', import.meta.url), 'utf8'); for (const m of t.matchAll(/api\.(write|put|remove)\(([^,]+),/g)) assert.ok(['L.PRINTS_PATH', 'SETTINGS_PATH'].includes(m[2])); assert.ok(!/readwrite/.test(t)); });
