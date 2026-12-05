const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');const {test}=require('node:test');
const src=fs.readFileSync(require.resolve('../js/view.js'),'utf8');const start=src.indexOf('// 空き時間：');const end=src.indexOf('\n}\n',start)+3;
const c=vm.createContext({sameDay:(a,b)=>a.toDateString()===b.toDateString()});vm.runInContext(src.slice(start,end),c);
const day=new Date(2026,11,4),at=(h,m=0)=>new Date(2026,11,4,h,m);
test('今日の空き時間：今より後の1時間以上を、予定と終日・空き扱いを除いて出す',()=>{
  const evs=[{start:at(10),end:at(11)},{start:at(13),end:at(13,30)},{allDay:true,start:at(0),end:at(24)},{transparent:true,start:at(15),end:at(16)}];
  assert.deepEqual(JSON.parse(JSON.stringify(c.freeGaps(evs,day,at(9,10)))),[[600-30,600],[660,780],[810,1260]].filter(([a,b])=>b-a>=60));
  assert.deepEqual(JSON.parse(JSON.stringify(c.freeGaps(evs,day,at(7)))),[[480,600],[660,780],[810,1260]]);
  assert.deepEqual(JSON.parse(JSON.stringify(c.freeGaps([],day,at(20,10)))),[]);
});
