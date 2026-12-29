import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {fileURLToPath} from 'node:url'
const result=await build({entryPoints:[fileURLToPath(new URL('./editor-history.ts',import.meta.url))],
  write:false,bundle:true,platform:'node',format:'esm',target:'es2022'})
const js=result.outputFiles[0].text
const {createHistory,share}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'))
let state={rows:[{name:'a',children:[1]},{name:'b'}]}
const old=structuredClone(state)
const h=createHistory({get:()=>state,set:x=>state=x,limit:2})
state.rows[0].name='new'
const patch=share(old,structuredClone(state))
assert.equal(patch.rows[1],old.rows[1])
assert.equal(patch.rows[0].children,old.rows[0].children)
h.push()
assert.ok(h.undo())
assert.deepEqual(state,old)
h.push()
assert.ok(h.canRedo())
state.rows[0].children.push(3)
assert.ok(h.redo())
assert.deepEqual(state.rows[0].children,[1])
assert.ok(h.undo())
assert.deepEqual(state.rows[0].children,[1,3])
state.rows[0].name='branch'
h.push()
assert.ok(!h.canRedo())
h.reset()
assert.ok(!h.canUndo())
let text='a'
const t=createHistory({get:()=>text,set:x=>text=x,limit:2})
for(text of ['b','c','d'])t.push()
assert.ok(t.undo()&&t.undo()&&!t.undo())
assert.equal(text,'b')
console.log('PASS history sharing, isolation, duplicate push, redo, branch and cap')

const base=[{id:'a',children:[1]},{id:'b',children:[2]}]
const shifted=share(base,[{id:'c'},...structuredClone(base)])
assert.equal(shifted[2],base[1])
const moved=share(base,[{id:'b',children:[3]},structuredClone(base[0])])
assert.equal(moved[1],base[0])
assert.deepEqual(moved[0].children,[3])
assert.deepEqual(base[1].children,[2])
assert.deepEqual(share(base,[{id:'b',children:[4]},{id:'b',children:[5]}]).map(v=>v.children[0]),[4,5])

let dense={name:'old',entities:Array.from({length:600},(_,i)=>({id:String(i),attrs:[{id:i}]}))}
const big=createHistory({get:()=>dense,set:v=>dense=v})
dense.entities[3].attrs[0].id=12
big.push()
dense.entities[400].attrs[0].id=99
dense.entities.unshift({id:'extra',attrs:[]})
big.push()
assert.ok(big.undo())
assert.equal(dense.entities[400].attrs[0].id,400)
assert.equal(dense.entities[3].attrs[0].id,12)
assert.ok(big.undo())
assert.equal(dense.entities[3].attrs[0].id,3)
assert.ok(big.redo()&&big.redo())
assert.equal(dense.entities[401].attrs[0].id,99)
console.log('PASS dense history nested isolation and shifted rows')

{
 let model={id:'a',n:1}
 const make=key=>{
  const history=createHistory({get:()=>model,set:value=>model=value})
  history.resume(key)
  return history
 }
 let one=make('work:er')
 model.n=2;one.push()
 const two=make('work:noer')
 assert.equal(two.canUndo(),false)
 one=make('work:er')
 assert.ok(one.undo())
 assert.equal(model.n,1)
 assert.ok(make('work:er').redo())
 assert.equal(model.n,2)
 model.n=5
 assert.equal(make('work:er').canUndo(),false)
 console.log('PASS isolated editor histories, remount, external replacement')
}

{
 let model={n:0}
 const mount=()=>{
  const h=createHistory({get:()=>model,set:value=>model=value})
  h.resume('isolation:er')
  return h
 }
 const stale=mount()
 model.n=1;stale.push()
 const live=mount()
 model.n=2;live.push()
 stale.reset()
 const resumed=mount()
 assert.ok(resumed.undo())
 assert.equal(model.n,1)
 assert.ok(resumed.undo())
 assert.equal(model.n,0)
 console.log('PASS stale editor callback does not replace active history')
}

{
 const store=new Map()
 let hide
 globalThis.window={addEventListener:(type,fn)=>{if(type==='pagehide')hide=fn}}
 globalThis.sessionStorage={
  getItem:key=>store.get(key),setItem:(key,value)=>store.set(key,value),removeItem:key=>store.delete(key)
 }
 let version=0
 const reload=()=>import('data:text/javascript;base64,'+Buffer.from(js).toString('base64')+'#'+ ++version)
 const tools=['er','noer','ra','translater']
 const mount=(mod,key,n)=>{
  const data={n}
  const history=mod.createHistory({get:()=>data,set:value=>Object.assign(data,value)})
  history.resume('local:'+key)
  return {data,history}
 }
 const first=await reload()
 for(const tool of tools){
  const {data,history}=mount(first,tool,0)
  for(let n=1;n<=12;n++){data.n=n;history.push()}
  assert.ok(history.undo())
 }
 hide()
 const second=await reload()
 for(const tool of tools){
  const {data,history}=mount(second,tool,11)
  assert.ok(history.redo())
  assert.equal(data.n,12)
  for(let i=0;i<9;i++)assert.ok(history.undo())
  assert.equal(history.undo(),false)
 }
 hide()
 assert.equal(mount(await reload(),'er',42).history.canUndo(),false)
 store.set('nkdb:undo:1','{broken')
 const fresh=mount(await reload(),'ra',3)
 assert.equal(fresh.history.canRedo(),false)
 fresh.data.n=4;fresh.history.push()
 sessionStorage.setItem=()=>{throw Error('quota')}
 assert.doesNotThrow(hide)
 const persistent=new Map()
 const makeStorage=m=>({getItem:key=>m.get(key),setItem:(key,v)=>m.set(key,v),removeItem:key=>m.delete(key)})
 globalThis.localStorage=makeStorage(persistent)
 const events={}
 const openWindow=async()=>{
  globalThis.window={__TAURI_INTERNALS__:{},addEventListener:(name,fn)=>events[name]=fn}
  globalThis.sessionStorage=makeStorage(new Map())
  return reload()
 }
 const native=mount(await openWindow(),'er',1)
 native.data.n=2;native.history.push()
 events.pagehide()
 assert.equal(persistent.size,0)
 events['nkdb:confirmed-close']()
 assert.equal(persistent.size,1)
 const reopened=mount(await openWindow(),'er',2)
 assert.ok(reopened.history.undo())
 assert.equal(reopened.data.n,1)
 events['nkdb:purged']({detail:'local'})
 assert.equal(persistent.size,0)
 assert.equal(mount(await openWindow(),'er',2).history.canUndo(),false)
 const left=mount(await openWindow(),'er',1)
 const leftClose=events['nkdb:confirmed-close'],leftHide=events.pagehide,leftStore=globalThis.sessionStorage
 left.data.n=2;left.history.push()
 const right=mount(await openWindow(),'er',1)
 right.data.n=3;right.history.push()
 events['nkdb:confirmed-close']()
 globalThis.sessionStorage=leftStore
 leftHide()
 await reload()
 events['nkdb:confirmed-close']()
 leftClose()
 const latest=mount(await openWindow(),'er',3)
 assert.ok(latest.history.undo())
 assert.equal(latest.data.n,1)
 console.log('PASS stale close does not replace newer native history')
 console.log('PASS native confirmed close, fresh window restore and project purge')
 const big=mount(await openWindow(),'noer',0)
 big.data.payload='x'.repeat(150000)
 for(let i=1;i<=10;i++){big.data.n=i;big.history.push()}
 events['nkdb:confirmed-close']()
 assert.ok(persistent.get('nkdb:native-undo:1').length<160000)
 const model={n:10,payload:big.data.payload}
 const history=(await openWindow()).createHistory({get:()=>model,set:value=>Object.assign(model,value)})
 history.resume('local:noer')
 for(let i=9;i>=2;i--){assert.ok(history.undo());assert.equal(model.n,i)}
 console.log('PASS reload before stale close and eight compact 150k history steps')
 // Exceed the previous per-model cap with a nested, editable fixture.
 const dense={n:0,entities:Array.from({length:4200},(_,i)=>({id:String(i),attrs:[{name:'field'+i,desc:'x'.repeat(60)}]}))}
 const resume=async()=>{
  const h=(await openWindow()).createHistory({get:()=>dense,set:value=>Object.assign(dense,value)})
  h.resume('large:er')
  return h
 }
 const large=await resume()
 for(let n=1;n<=12;n++){
  dense.entities[21].attrs[0].name='field'+n
  large.push()
 }
 assert.ok(large.undo()&&large.undo())
 events['nkdb:confirmed-close']()
 const bytes=JSON.stringify(dense).length
 assert.ok(bytes>384*1024&&bytes<640*1024)
 assert.ok(persistent.get('nkdb:native-undo:1').length<=800*1024)
 const restored=await resume()
 assert.ok(restored.redo()&&restored.redo())
 assert.equal(dense.entities[21].attrs[0].name,'field12')
 for(let n=11;n>=2;n--){
  assert.ok(restored.undo())
  assert.equal(dense.entities[21].attrs[0].name,'field'+n)
 }
 events.pagehide()
 const prior=sessionStorage.getItem('nkdb:undo:1')
 assert.ok(prior)
 dense.n++;restored.push()
 sessionStorage.setItem=()=>{throw Error('quota')}
 events.pagehide()
 assert.equal(sessionStorage.getItem('nkdb:undo:1'),prior)
 console.log('PASS dense checkpoint, two redo, ten undo, quota preservation',bytes)
 const overflow=await resume()
 dense.payload='y'.repeat(900000)
 overflow.push()
 events.pagehide()
 assert.ok(!sessionStorage.getItem('nkdb:undo:1'))
 assert.ok(overflow.undo())
 assert.equal(dense.n,1)
 console.log('PASS over-budget model skipped, live undo retained')
 delete globalThis.localStorage
 delete globalThis.window
 delete globalThis.sessionStorage
 console.log('PASS four history slots across reload, bounded stacks, replacement, corruption and quota')
}
