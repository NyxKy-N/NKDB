import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import ts from 'typescript'
const source=readFileSync(new URL('./er-input-selection.ts',import.meta.url),'utf8')
const js=ts.transpile(source,{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022})
const {captureSelection}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'))

function check(before,after,start,end,a,b,direction='forward'){
  let range
  const input={value:before,selectionStart:start,selectionEnd:end,selectionDirection:direction}
  const restore=captureSelection(input)
  // Vue may reuse and patch the same element, or replace it altogether.
  input.value=after
  const field={get value(){return after},focus(opts){assert.equal(opts.preventScroll,true)},
    setSelectionRange(...args){range=args}}
  restore(field)
  assert.deepEqual(range,[a,b,direction])
  Object.assign(input,{focus:field.focus,setSelectionRange:field.setSelectionRange})
  range=null
  restore(input)
  assert.deepEqual(range,[a,b,direction])
  assert.equal(input.value,after)
}
check('name','name',1,3,1,3,'backward')
check('name','😀name',1,3,3,5,'backward')
check('name','name!',1,3,1,3)
check('name','name!',2,2,2,2,'none')
check('name','name!',4,4,5,5)
check('name','nXe',1,3,2,2)
check('name','naXme',1,3,3,3)
check('name','!name?',1,3,2,4)
check('name','',1,3,0,0)
check('name','me',2,4,0,2)
