const fs=require('node:fs');
const assert=require('node:assert/strict');
const src=fs.readFileSync('assets/js/recovery.js','utf8');
const merge=Function('WS','problem',src.slice(src.indexOf('  function mergeProject'),src.indexOf('  async function saveTag'))+';return mergeProject')({check(){}},code=>Error(String(code)));
const entity=(id, x=0,name=id,attributes=[])=>({id,x,name,attributes});
const project=(entities,relationships=[])=>({data:{er:{model:{entities,relationships}}}});
const base=project([entity('a')]);
const ours=project([entity('a',0,'ours',[entity('c')]),entity('x')]);
const theirs=project([entity('a',18,'a',[entity('d')]),entity('y')]);
const rows=merge(base,ours,theirs).data.er.model.entities;
assert.deepEqual(rows,[entity('a',18,'ours',[entity('c'),entity('d')]),entity('x'),entity('y')]);
assert.throws(()=>merge(base,ours,project([])),/412/);
assert.throws(()=>merge(base,ours,project([entity('a',0,'other')])),/412/);
assert.throws(()=>merge(base,project([]),project([entity('a')],[{id:'r',participants:[{entityId:'a'}]}])),/412/);
assert.throws(()=>merge(base,{...ours,database:'one'},{...theirs,database:'two'}),/412/);
const attrs=s=>project([entity('e',0,'e',[...s].map(id=>({id})))]);
for(const [l,r] of [['ABC','AXB'],['AXB','ABC']]){
  assert.equal(merge(attrs('AB'),attrs(l),attrs(r)).data.er.model.entities[0].attributes.map(a=>a.id).join(''),'AXBC');
}
assert.throws(()=>merge(attrs('AB'),attrs('AXYB'),attrs('AYXB')),/412/);
console.log('PASS name + position, concurrent entities and attributes, conflicting rename, deletion, dangling link and database');
