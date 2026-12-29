import {it,expect} from 'vitest'
import {renameRevision} from '../rename-revision'

it('rejects a stale rename without adopting a new baseline',()=>{
  const current={name:'initial'}
  const pending=renameRevision(current,undefined,'local','initial')!
  const changed={name:'remote'}
  expect(renameRevision(changed,pending,'second','local')).toBeUndefined()
  expect(renameRevision(changed,undefined,'second','initial')).toBeUndefined()
  expect(renameRevision({...current,deleted:true},pending,'second','local')).toBeUndefined()
  expect(renameRevision(undefined,pending,'second','local')).toBeUndefined()
  expect(pending).toEqual({from:'initial',to:'local'})
  expect(renameRevision(current,pending,'  second ','local')).toEqual({from:'initial',to:'second'})
  expect(renameRevision(current,pending,'initial','local')).toEqual({from:'initial',to:'initial'})
  expect(renameRevision(changed,undefined,'final','remote')).toEqual({from:'remote',to:'final'})
})
