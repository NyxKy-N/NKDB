import {it,expect,vi} from 'vitest'
import {pendingEdit} from '../../packages/core/pending-edit'
it('makes destructive decisions single-use even if the command fails',()=>{
  const model={items:[]}
  const action=pendingEdit('delete',()=>model,()=>({route:'er'}))
  expect(()=>action.commit(()=>{throw Error('rejected')})).toThrow('rejected')
  expect(action.commit(()=>{})).toBe(false)
})
it('prevents a delayed choice from affecting another project, revision or session',()=>{
  for(const mutation of ['model','replacement','project','guest','route','room']){
    let model={id:'same',columns:['k1','k2']}
    const context={project:'A',guest:false,room:false,route:'tools'}
    const action=pendingEdit('reset',()=>model,()=>context)
    switch(mutation){
      case 'model':model.columns.reverse();break
      case 'replacement':model=structuredClone(model);break
      case 'project':context.project='B';break
      case 'guest':context.guest=true;break
      case 'room':context.room=true;break
      case 'route':context.route='home'
    }
    const change=vi.fn()
    expect(action.commit(change)).toBe(false)
    expect(change).not.toHaveBeenCalled()
  }
})
it('applies a matching edit exactly once',()=>{
  const model={id:'same'}
  const change=vi.fn()
  const action=pendingEdit('edit-group',()=>model,()=>({route:'tools'}))
  expect(action.commit(change)).toBe(true)
  expect(action.commit(change)).toBe(false)
  expect(change).toHaveBeenCalledTimes(1)
  expect(change).toHaveBeenCalledWith(model)
})

it('rejects a stale nested collection conversion while allowing a fresh retry',()=>{
  let model={collections:[{id:'one',fields:[{id:'f',ref:'two'}]},{id:'two',fields:[]}]}
  const context={project:'A',route:'tools/noer',guest:false}
  const preview=()=>pendingEdit('replace',()=>model,()=>context)
  const command=preview(),write=vi.fn()
  context.project='B'
  expect(command.commit(write)).toBe(false)
  const swapped=preview()
  model=structuredClone(model)
  expect(swapped.commit(write)).toBe(false)
  const edited=preview()
  model.collections[0]!.fields[0]!.ref='three'
  expect(edited.commit(write)).toBe(false)
  expect(write).not.toHaveBeenCalled()
  expect(preview().commit(write)).toBe(true)
  expect(write).toHaveBeenCalledTimes(1)
})
