import {describe,expect,it} from 'vitest'
import {tableRevisions} from '../../packages/core/table-revision'
import {editSession} from '../../packages/core/edit-session'

type Row={id:string,name:string,attrs:string[],foreignKeys?:{refColumns:string[]}[]}
const table=(id:string):Row=>({id,name:'same',attrs:['tenant','id'],foreignKeys:[{refColumns:['tenant','id']}]})
function fixture(){
  const state={
    model:{} as {syncBaseline?:Row[]},
    tables:[table('before')],syncBaseline:null as Row[]|null,annotations:['before'] as string[]|undefined
  }
  const adapter=tableRevisions<Row,string>(state,v=>v as string[])
  return {state,adapter,session:editSession(adapter.get,adapter.set,60)}
}

describe('translatER local revision',()=>{
  it('restores merge baseline, source, ordered columns and comments in one step',()=>{
    const {state,adapter,session}=fixture()
    const original=structuredClone(adapter.get())
    state.tables=[table('after')]
    state.syncBaseline=structuredClone(state.tables)
    state.annotations=['after']
    const changed=structuredClone(adapter.get())
    expect(session.dispatch({type:'commit'})).toBe(true)
    expect(session.dispatch({type:'undo'})).toBe(true)
    expect(adapter.get()).toEqual(original)
    expect(state.model.syncBaseline).toBeUndefined()
    expect(session.dispatch({type:'redo'})).toBe(true)
    expect(adapter.get()).toEqual(changed)
    expect(state.model.syncBaseline).toEqual(changed.syncBaseline)
    expect(state.model.syncBaseline).not.toBe(state.syncBaseline)
    state.annotations=undefined
    session.dispatch({type:'commit'})
    session.dispatch({type:'undo'})
    expect(adapter.get()).toEqual(changed)
  })
  it('upgrades array steps without inventing comments or mutating the draft',()=>{
    const {adapter,state}=fixture()
    const old=[table('legacy')]
    const step=adapter.upgrade(old)
    expect(step.tables).toEqual(old)
    expect(step.syncBaseline).toBeNull()
    step.annotations.push('new')
    expect(state.annotations).toEqual(['before'])
    expect(()=>adapter.upgrade([{attrs:null}])).toThrow()
    expect(()=>adapter.upgrade({...step,syncBaseline:{}})).toThrow()
    expect(state.tables).toEqual([table('before')])
  })
  it('detaches a changed row and shares the remainder of a large revision',()=>{
    const {state,session}=fixture()
    state.tables=Array.from({length:512},(_,i)=>table(String(i)))
    session.dispatch({type:'reset'})
    const rows=session.read().current.tables
    state.tables[20]!.foreignKeys![0]!.refColumns.reverse()
    session.dispatch({type:'commit'})
    expect(session.read().current.tables[10]).toBe(rows[10])
    expect(session.read().current.tables[20]).not.toBe(rows[20])
    expect(rows[20]!.foreignKeys![0]!.refColumns).toEqual(['tenant','id'])
    expect(session.dispatch({type:'undo'})).toBe(true)
    expect(state.tables).toEqual(rows)
    expect(state.tables[10]).not.toBe(rows[10])
  })
})
