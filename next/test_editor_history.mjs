import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import ts from 'typescript'
const src=readFileSync(new URL('./editor-history.ts',import.meta.url),'utf8')
const js=ts.transpile(src,{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022})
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
