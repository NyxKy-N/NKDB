import assert from 'node:assert/strict'
import * as Y from 'yjs'
import {watchText,editText} from './text-merge.ts'

// One editor keeps its draft across several remote changes, then replaces
// only its original characters. Test UTF-16 boundaries and a second local edit.
const a = new Y.Doc(), b = new Y.Doc()
const left=a.getText('name'), right=b.getText('name')
const sync=(from,to)=>Y.applyUpdate(to,Y.encodeStateAsUpdate(from,Y.encodeStateVector(to)))
left.insert(0,'A😀B')
sync(a,b)
watchText(left)
right.insert(1,'新')
sync(b,a)
right.insert(right.length,'📚')
sync(b,a)
a.transact(()=>editText(left,'A😀B','A😃B'))
assert.equal(left.toString(),'A新😃B📚')
a.transact(()=>editText(left,'A😃B','B'))
assert.equal(left.toString(),'新B📚')
sync(a,b)
assert.equal(right.toString(),left.toString())
watchText(left,true)
editText(left,left.toString(),'C')
sync(a,b)
assert.equal(right.toString(),'C')
a.destroy()
b.destroy()
console.log('PASS parked draft, two remote inserts, emoji replacement, delete, resync')
