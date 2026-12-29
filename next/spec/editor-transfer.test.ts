import {it,expect} from 'vitest'
import {editorTransfer} from '../editor-transfer'
function setup(){
  const scope={project:'one',room:false,guest:false}
  const transfer=editorTransfer(()=>scope)
  const model={entities:[{id:'one',name:'Orders'}]}
  transfer.send('noer',()=>model)
  return {scope,transfer,model}
}
it('delivers once to the intended tool without aliasing the source',()=>{
  const {transfer,model}=setup()
  transfer.navigate('#/tools/noer')
  const delivery=transfer.take('noer')!
  expect(delivery.model).toEqual(model)
  expect(delivery.model).not.toBe(model)
  expect(transfer.take('noer')).toBeUndefined()
  model.entities[0].name='Changed'
  expect(delivery.current()).toBe(false)
})
it('discards abandoned navigation, replacement and ownership changes',()=>{
  const {transfer}=setup()
  transfer.navigate('#/tools/projects')
  expect(transfer.take('noer')).toBeUndefined()
  for(const key of ['project','room','guest'] as const){
    const {scope,transfer}=setup()
    if(key==='project')scope.project='two'
    else scope[key]=true
    expect(transfer.take('noer')).toBeNull()
  }
  const live=setup()
  live.transfer.send('translater',()=>live.model)
  expect(live.transfer.take('noer')).toBeUndefined()
  expect(live.transfer.take('translater')).toBeUndefined()
})
