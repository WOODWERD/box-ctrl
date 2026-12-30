import test from 'node:test';import assert from 'node:assert/strict';import * as c from '../site/core.js';
const ids=(...a)=>a.map((id)=>({id,name:'X',qty:1}));const out=(l)=>l.map((b)=>b.id);
test('BX-A162 Change all keeps D numbers and left or right marks',()=>{
  assert.deepEqual(out(c.applyPrefix(ids('WW-P016','WW-P016-D1','WW-P016-D1 <','WW-P016-D1 >','WW-P017-T2'),'WW-')),['WW-016','WW-016-D1','WW-016-D1 <','WW-016-D1 >','WW-017-T2']);
  assert.deepEqual(out(c.applyPrefix(ids('WW-016','WW-016-D3 >'),'KB-')),['KB-016','KB-016-D3 >']);
});
test('BX-R231 a number that does not fit is left alone and listed, and none is used twice',()=>{
  const p=c.planPrefix(ids('MISC','WW-P003','WW-P003-D1','WW-003','WW-P004','KB-004'),'WW-');
  assert.deepEqual(p.next,['MISC','WW-P003','WW-P003-D1','WW-003','WW-004','KB-004']);assert.equal(p.left.length,4);
  assert.equal(new Set(p.next).size,p.next.length);
});
test('BX-A162 Number all numbers boxes only',()=>{
  const l=ids('WW-016','WW-016-D1','WW-016-D1 <','WW-016-D1 >','WW-016-D2','WW-040','WW-019-D2','WW-019','WW-019-D1','MISC','');
  assert.deepEqual(out(c.renumber(l,'WW-',1)),['WW-001','WW-001-D1','WW-001-D1 <','WW-001-D1 >','WW-001-D2','WW-002','WW-003-D2','WW-003','WW-003-D1','MISC','WW-004']);
});
test('Number all never repeats an ID',()=>{
  const l=ids('A-1','A-1','B-1-D1','WW-002x','A-1-D1');const o=out(c.renumber(l,'WW-',1));assert.equal(new Set(o).size,o.length);
});
