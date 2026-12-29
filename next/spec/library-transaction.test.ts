import {afterEach,it,expect,vi} from 'vitest'
import {store} from '../model-store'
import {saveNamedModel,removeNamedModel} from '../model-library'

afterEach(()=>vi.unstubAllGlobals())

function fixture(){
  const data=new Map<string,string>()
  const fail={index:false}
  const storage={
    getItem:(k:string)=>data.get(k)??null,
    setItem:(k:string,v:string)=>{
      if(fail.index&&k.includes(':index:'))throw Error('quota')
      data.set(k,v)
    },
    removeItem:(key:string)=>data.delete(key)
  }
  vi.stubGlobal('window',{nkDisk:{storage}})
  vi.stubGlobal('location',{hash:'#/tools/ra'})
  vi.stubGlobal('WS',{id:'A',t:(en:string)=>en})
  const ui={toast:vi.fn(),prompt:vi.fn(async()=>'copy'),confirm:vi.fn(async()=>true)}
  vi.stubGlobal('DDB',{store,ui})
  const model={name:'live',id:'1'},changed=vi.fn()
  const save=()=>saveNamedModel('ra','Save',{isConnected:true} as HTMLElement,()=>model,changed)
  return {data,fail,ui,model,changed,save}
}

it('does not rename or report success on a failed index write, then retries once',async()=>{
  const {fail,ui,model,changed,save}=fixture()
  fail.index=true
  await save()
  expect(store.load('ra','copy')).toBeNull()
  expect(model.name).toBe('live')
  expect(changed).not.toHaveBeenCalled()
  expect(ui.toast).toHaveBeenLastCalledWith(expect.any(String),'err')
  fail.index=false
  await save()
  expect(store.load('ra','copy').model).toEqual({name:'copy',id:'1'})
  expect(changed).toHaveBeenCalledTimes(1)
})
it('protects cancelled and stale overwrites including same-name saves in another tab',async()=>{
  const {ui,save,changed,model}=fixture()
  store.save('ra','copy',{name:'old'})
  ui.confirm.mockResolvedValueOnce(false)
  await save()
  expect(store.load('ra','copy').model.name).toBe('old')
  ui.confirm.mockImplementationOnce(async()=>{
    store.save('ra','copy',{name:'other'})
    return true
  })
  await save()
  expect(store.load('ra','copy').model.name).toBe('other')
  expect(model.name).toBe('live')
  expect(changed).not.toHaveBeenCalled()
})
it('keeps the row on a failed delete or stale timestamp',()=>{
  const {fail,ui}=fixture()
  store.save('er','row',{name:'diagram'})
  const prior=store.load('er','row')
  expect(removeNamedModel('er','row',prior.savedAt-1)).toBe(false)
  fail.index=true
  expect(removeNamedModel('er','row',prior.savedAt)).toBe(false)
  expect(store.load('er','row')).toEqual(prior)
  expect(ui.toast).toHaveBeenLastCalledWith(expect.any(String),'err')
  fail.index=false
  expect(removeNamedModel('er','row',prior.savedAt)).toBe(true)
  expect(store.load('er','row')).toBeNull()
})
