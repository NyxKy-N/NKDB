import {it,expect} from 'vitest'
import {workloadRevision} from '../noer-workload'
const input={mode:'KV',key:'f',reads:10,writes:2}
function collection(){
  return {id:'c',name:'A',fields:[{id:'f',name:'k',type:'string'}],x:0,y:0,workload:{...input}}
}
it('guards saves against a changed collection, project or remote edit',()=>{
  const doc=collection()
  let live=[doc]
  const save=workloadRevision(()=>live)
  expect(save(doc,{...input,reads:20})).toBe(true)
  expect(save(doc,{...input,reads:30})).toBe(true)
  live=[collection()]
  expect(save(doc,input)).toBe(false)
  live=[doc]
  doc.workload.writes=5
  expect(save(doc,input)).toBe(false)
  expect(doc.workload).toEqual({...input,reads:30,writes:5})
})
it('rejects invalid quantities, missing fields and duplicate access keys',()=>{
  const doc=collection()
  const save=workloadRevision(()=>[doc])
  for(const patch of [{key:'deleted'},{reads:-1},{reads:1.5},{reads:NaN},{writes:1e9+1},{secondary:'f'}]){
    expect(save(doc,{...input,...patch})).toBe(false)
  }
  expect(doc.workload).toEqual(input)
})
