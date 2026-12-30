import test from 'node:test';
import assert from 'node:assert/strict';
import { timelessActive, normalizeTimeless, applyTimelessScene, applyTimelessUpdate, temporalDate, shiftTimeless, pruneTimeless, temporalHeaderView, timelessMemoryLines } from '../modules/timeless.js';
const fresh=()=>({timeless:normalizeTimeless(null)});
test('only the enabled Timeless infoblock activates temporal memory; old state normalizes',()=>{
 assert.equal(timelessActive({enabled:true,infoblock:true,infoblockTheme:'timeless'}),true);
 assert.equal(timelessActive({enabled:true,infoblock:true,infoblockTheme:'observatory'}),false);
 assert.equal(timelessActive({enabled:false,infoblock:true,infoblockTheme:'timeless'}),false);
 assert.deepEqual(normalizeTimeless(null).jumps,[]);
 assert.equal(temporalDate('1784-02-31'),''); assert.equal(temporalDate('0874-01-01'),'0874-01-01');
});
test('backward travel preserves origin and narrative order, return updates origin',()=>{
 const s=fresh();
 applyTimelessScene(s,{date:'2012-10-14',clock:'16:42',location:'London'},1);
 applyTimelessScene(s,{jump:'uncontrolled',date:'1784-06-23',clock:'19:15',location:'London',returnAt:'21:15'},2);
 assert.equal(s.timeless.origin.date,'2012-10-14');
 assert.equal(s.timeless.current.date,'1784-06-23');
 applyTimelessScene(s,{date:'1784-06-24',clock:'01:00'},3);
 assert.equal(s.timeless.origin.clock,'16:42');
 assert.equal(s.timeless.jumps.length,1);
 applyTimelessScene(s,{jump:'return',date:'2012-10-14',clock:'17:00',location:'London'},4);
 assert.equal(s.timeless.origin.clock,'17:00');
 assert.equal(s.timeless.returnAt,'');
 assert.deepEqual(s.timeless.jumps.map(j=>j.type),['uncontrolled','return']);
});
test('unknown arrival clears stale destination, and repeated tag does not duplicate trip',()=>{
 const s=fresh();
 applyTimelessScene(s,{date:'2012-10-14',clock:'16:42',location:'London',era:'Modern'},1);
 applyTimelessScene(s,{jump:'controlled'},2);
 assert.equal(s.timeless.current.date,''); assert.equal(s.timeless.current.clock,''); assert.equal(s.timeless.current.place,'');
 assert.deepEqual(s.timeless.context,{});
 applyTimelessScene(s,{jump:'controlled'},2);
 assert.equal(s.timeless.jumps.length,1);
});
test('model interval adds historical context and version-specific knowledge; rejects future indices and stale current',()=>{
 const s=fresh();
 applyTimelessScene(s,{date:'2012-10-14',clock:'16:42'},1);
 applyTimelessScene(s,{jump:'controlled',date:'1784-06-23',clock:'19:15'},2);
 applyTimelessUpdate(s,{current:{date:'2012-10-14'},context:{era:'Modern'},jumps:[{at:9,type:'return'}]},[1,2],2);
 assert.equal(s.timeless.current.date,'1784-06-23');assert.equal(s.timeless.jumps.length,1);assert.deepEqual(s.timeless.context,{});
 applyTimelessUpdate(s,{context:{era:'Georgian England'},facts:[{at:2,title:'Letter',date:'1784-06-23',type:'secret',knownBy:'Older Corvus',hiddenFrom:'Younger Corvus',detail:'A later letter'}]},[2],2);
 assert.equal(s.timeless.context.era,'Georgian England');assert.match(timelessMemoryLines(s.timeless).join(' '),/Younger Corvus/);
 applyTimelessScene(s,{jump:'return',date:'2012-10-14'},3);
 applyTimelessUpdate(s,{current:{date:'1784-06-23'},context:{era:'Georgian England'}},[2],2);
 assert.equal(s.timeless.current.date,'2012-10-14');assert.deepEqual(s.timeless.context,{});
});
test('missed live tag can be recovered in interval; no date-only inferred travel',()=>{
 const s=fresh();
 applyTimelessScene(s,{date:'2012-10-14'},1);
 applyTimelessScene(s,{},2);
 applyTimelessUpdate(s,{jumps:[{at:2,type:'uncontrolled',from:{date:'2012-10-14'},to:{date:'1784-06-23'}}],current:{date:'1784-06-23'},mode:'away'},[2],2);
 assert.equal(s.timeless.current.date,'1784-06-23');assert.equal(s.timeless.mode,'away');
 applyTimelessScene(s,{date:'1784-06-20'},3);
 assert.equal(s.timeless.jumps.length,1);
});
test('per-message header stays lightweight and branch/index remap removes future knowledge',()=>{
 const s=fresh();
 applyTimelessScene(s,{date:'2012-01-01'},1);
 applyTimelessScene(s,{jump:'controlled',date:'1784-01-01'},2);
 applyTimelessUpdate(s,{facts:[{at:2,title:'Letter',type:'secret'}]},[2],2);
 applyTimelessScene(s,{jump:'return',date:'2012-01-01'},3);
 const p=pruneTimeless(s.timeless,3);
 assert.equal(p.current.date,'1784-01-01');assert.equal(p.jumps.length,1);
 assert.equal(shiftTimeless(p,n=>n+1).jumps[0].at,3);
 assert.equal(temporalHeaderView(p).jumps,undefined);
 assert.equal(temporalHeaderView(p).facts,undefined);
});
