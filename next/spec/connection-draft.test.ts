import {it,expect,vi} from 'vitest'
import {connectionDraft,storeConnectionDraft} from '../connection-draft'

const base='https://example.invalid/'
it('stores only endpoint and workspace while typing',()=>{
  const draft=connectionDraft('/api/projects/','room',base)
  const setItem=vi.fn()
  storeConnectionDraft({getItem:()=>JSON.stringify({server:'old',token:'unsubmitted',linked:false}),setItem},'key',draft)
  expect(setItem).toHaveBeenCalledWith('key',JSON.stringify({server:'/api/projects/',room:'room',linked:false}))
  for(const endpoint of ['https://u:pw@example.invalid/','/api?token=sample','/api#token','file:///tmp']){
    expect(connectionDraft(endpoint,'invalid/name',base)).toEqual({server:'',room:'',linked:false})
  }
})
it('never overwrites a late link or an unreadable record',()=>{
  const setItem=vi.fn()
  for(const saved of ['{','{"uid":"active"}','{"linked":true}']){
    storeConnectionDraft({getItem:()=>saved,setItem},'key',connectionDraft('/','a',base))
  }
  expect(setItem).not.toHaveBeenCalled()
  const denied=()=>{throw Error('disabled')}
  expect(()=>storeConnectionDraft({getItem:denied,setItem},'key',connectionDraft('/','a',base))).not.toThrow()
})
