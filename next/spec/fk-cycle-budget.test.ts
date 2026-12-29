import {describe,expect,it} from 'vitest'
import {detectFkCycles,inspectReferences,type RefTable} from '../reference-model'

function graph(count:number){
 const tables:RefTable[]=Array.from({length:count},(_,i)=>({id:String(i),name:'T'+i,attrs:[{name:'id',pk:true}]}))
 function link(from:number,to:number,required=true){
  const attrs=tables[from].attrs
  attrs.push({name:'f'+attrs.length,fk:true,_nn:required,
   _fk:{tableId:tables[to].id,table:tables[to].name,column:'id'}})
 }
 return {tables,link}
}

describe('foreign key validation work bound',()=>{
 it('distinguishes an ID from an equal legacy table name, even in reverse input order',()=>{
  const a:RefTable={id:'B',name:'A',attrs:[{name:'id',pk:true}]}
  const b:RefTable={name:'B',attrs:[{name:'id',pk:true},
   {name:'a',fk:true,_fk:{tableId:'B',table:'A',column:'id'}}]}
  expect(detectFkCycles([a,b])).toEqual([])
  expect(detectFkCycles([b,a])).toEqual([])
  a.attrs.push({name:'b',fk:true,_fk:{table:'B',column:'id'}})
  expect(detectFkCycles([a,b])).toEqual([{path:['A','B','A'],self:false,allNotNull:false}])
 })
 it('keeps canonical ID rotation and table insertion order across components',()=>{
  const {tables,link}=graph(5)
  tables[0].id='Z'
  link(0,2);link(2,0);link(1,3);link(3,1);link(2,4);link(4,2)
  expect(detectFkCycles(tables).map(c=>c.path)).toEqual([
   ['T2','T0','T2'],['T1','T3','T1'],['T2','T4','T2']
  ])
 })
 it('distinguishes same-name targets by ID and retains warning-only edges',()=>{
  const {tables}=graph(3)
  const [a,b,c]=tables
  c.name=b.name
  b.attrs[0]._type='INT'
  a.attrs.push({name:'toB',_type:'SMALLINT',fk:true,_fk:{tableId:b.id,table:b.name,column:'id'}})
  c.attrs.push({name:'toA',fk:true,_fk:{tableId:a.id,table:a.name,column:'id'}})
  expect(inspectReferences(tables,en=>en).map(d=>d.code)).toEqual(['type-compat'])
  b.attrs.push({name:'toA',fk:true,_fk:{tableId:a.id,table:a.name,column:'id'}})
  expect(inspectReferences(tables,en=>en).map(d=>d.code)).toEqual(['type-compat','fk-cycle'])
 })
 it('retains both small mandatory cycles beside a chain and a dense component',()=>{
  const {tables,link}=graph(86)
  link(0,1);link(1,0);link(1,2);link(2,1)
  const expected=detectFkCycles(tables)
  expect(expected).toHaveLength(2)
  for(let i=3;i<44;i++)link(i,i+1)
  link(2,3)
  expect(detectFkCycles(tables)).toEqual(expected)
  for(let i=45;i<86;i++)for(let d=1;d<=6;d++)link(i,45+(i-45+d)%41)
  const dense=detectFkCycles(tables)
  expect(dense.filter(c=>!c.representative)).toEqual(expected)
  expect(dense.filter(c=>c.representative)).toHaveLength(1)
 })
 it('finds mandatory subcycles and optional return paths within each dense island',()=>{
  const {tables,link}=graph(48)
  for(let start=0;start<48;start+=12){
   for(let i=0;i<12;i++)for(let j=0;j<12;j++){
    if(i!==j)link(start+i,start+j,(i<6)===(j<6))
   }
   link(start,start,false)
  }
  const result=detectFkCycles(tables)
  expect(result.filter(c=>c.self)).toHaveLength(4)
  expect(result.filter(c=>c.representative&&c.allNotNull)).toHaveLength(8)
  expect(result.filter(c=>c.representative&&!c.allNotNull)).toHaveLength(4)
 })
 it('excludes missing and mixed-target composite columns while retaining their diagnostics',()=>{
  const {tables,link}=graph(3)
  link(1,0)
  const a=tables[0]
  a.attrs.push({name:'b',fk:true,_fk:{table:'T1',column:'id',group:'g'}},
   {name:'c',fk:true,_fk:{table:'T2',column:'id',group:'g'}},
   {name:'d',fk:true,_fk:{table:'T1',column:'missing'}})
  expect(inspectReferences(tables,en=>en).map(d=>d.code)).toEqual(['target-missing','target-missing'])
  expect(detectFkCycles(tables)).toEqual([])
 })
 it('keeps table FK errors separate from actual dependency cycles',()=>{
  const {tables,link}=graph(2)
  link(1,0)
  const [a,b]=tables
  a.attrs.push({name:'x'},{name:'y'})
  b.attrs.push({name:'second',pk:true})
  const fk={id:'ref',columns:['x','y'],refTable:'T1',refColumns:['second','id']}
  a.foreignKeys=[fk]
  expect(inspectReferences(tables,en=>en).map(d=>d.code)).toEqual(['composite-order'])
  fk.refColumns=['id','missing']
  expect(inspectReferences(tables,en=>en).map(d=>d.code)).toEqual(['target-missing'])
  fk.refColumns=['id']
  expect(inspectReferences(tables,en=>en).map(d=>d.code)).toEqual(['fk-arity-mismatch'])
  fk.refColumns=['id','second']
  expect(detectFkCycles(tables)).toEqual([{path:['T0','T1','T0'],self:false,allNotNull:false}])
 })
 it('checks a dense schema and reports real paths of both types',()=>{
  const {tables,link}=graph(128)
  for(let i=0;i<128;i++)for(let d=1;d<=6;d++)link(i,(i+d)%128,d!==2)
  link(4,4,false)
  const cycles=detectFkCycles(tables)
  expect(cycles).toHaveLength(3)
  expect(cycles.some(c=>c.self&&!c.allNotNull)).toBe(true)
  for(const required of [true,false]){
   const cycle=cycles.find(c=>!c.self&&c.allNotNull===required)!
   expect(cycle.representative).toBe(true)
   expect(cycle.path.at(-1)).toBe(cycle.path[0])
   const edges=cycle.path.slice(1).map((name,i)=>{
    const table=tables[Number(cycle.path[i].slice(1))]
    return table.attrs.find(a=>a._fk?.table===name)
   })
   expect(edges.every(Boolean)).toBe(true)
   expect(edges.every(e=>e?._nn)).toBe(required)
  }
  expect(inspectReferences(tables,en=>en).filter(d=>d.code==='fk-cycle')).toHaveLength(3)
 })
 it('does not infer cycles from exponential DAG paths, including a long chain',()=>{
  const {tables,link}=graph(240)
  for(let i=0;i<239;i++)for(let d=1;d<=6&&i+d<240;d++)link(i,i+d)
  expect(detectFkCycles(tables)).toEqual([])
  link(239,0)
  expect(detectFkCycles(tables)[0].path.length).toBeGreaterThan(32)
 })
 it('keeps all small cycles and independent mandatory subgraphs',()=>{
  const {tables,link}=graph(80)
  link(0,1);link(1,0);link(1,2,false);link(2,1);link(2,3);link(3,2)
  const small=detectFkCycles(tables)
  expect(small).toHaveLength(3)
  expect(small.every(c=>!c.representative)).toBe(true)
  for(let i=4;i<79;i++)link(i,i+1)
  link(79,79)
  const large=detectFkCycles(tables)
  expect(large.filter(c=>c.allNotNull&&!c.self)).toHaveLength(2)
  expect(large.filter(c=>!c.allNotNull)).toHaveLength(1)
  expect(large.filter(c=>c.self)).toHaveLength(1)
 })
})
