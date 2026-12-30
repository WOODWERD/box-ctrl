import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {suggestIcon} from '../site/match.js';
const D=process.env.ICON_SETS||'',BOX=process.env.BOX_AT||'';
const has=(f)=>fs.existsSync(f);
function score(rows){const t={right:0,wrong:0,blank:0};for(const b of rows){const r=suggestIcon(b,{group:b.group,parents:b.parents});if(!r.sure)t.blank++;else if(r.icon===b.icon||(b.also||[]).includes(r.icon))t.right++;else t.wrong++;}return t;}
// the list as it stood when the spec's numbers were measured (commit 254f189)
test('The real labels, with their icons cleared',{skip:!has(BOX)},()=>{const L=JSON.parse(fs.readFileSync(BOX)),G=Object.fromEntries(L.groups.map((g)=>[g.id,g.name])),parents=new Set(L.boxes.map((b)=>b.name.toUpperCase()));const s=score(L.boxes.filter((b)=>!/^WW-P/.test(b.id)).map((b)=>({...b,group:G[b.groupId],parents})));console.log('real',s);assert.ok(s.right>=67&&s.wrong<=4);});
test('The two made-up lists',{skip:!has(D+'setA.json')},()=>{const s=['setA','setB'].map((f)=>score(JSON.parse(fs.readFileSync(D+f+'.json')).map((b)=>({...b,parents:new Set()}))));console.log('made up',s);assert.ok(s[0].right+s[1].right>=90&&s[0].wrong+s[1].wrong<=3);});
