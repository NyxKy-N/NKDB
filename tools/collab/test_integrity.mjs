import assert from 'node:assert/strict'
import * as Y from 'yjs'
import {incomplete,fragmentWindow} from './integrity.ts'

for (const remove of [false,true]) {
  const author=new Y.Doc(), guest=new Y.Doc()
  const updates=[]
  author.on('update',data=>updates.push(data))
  const model=author.getMap('er')
  model.set('name','original')
  if(remove)model.delete('name')
  else model.set('name','next')
  Y.applyUpdate(guest,updates[1])
  assert.equal(incomplete(guest),true)
  Y.applyUpdate(guest,updates[0])
  assert.equal(incomplete(guest),false)
  assert.deepEqual(guest.getMap('er').toJSON(),model.toJSON())
  guest.destroy()
  author.destroy()
}
assert.deepEqual([0,131072,262144,0].map(n=>fragmentWindow(true,false,n)),[4,2,1,4])
assert.equal(fragmentWindow(true,true,0),1)
assert.equal(fragmentWindow(false,false,0),1)
console.log('PASS missing insert/delete dependencies and relay pacing')
