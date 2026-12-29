import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest'
import {editorHistory,editorPending} from '../editor-pending'

describe('editor draft boundary',()=>{
  beforeEach(()=>{
    vi.useFakeTimers()
    vi.stubGlobal('window',Object.assign(new EventTarget(),{setTimeout}))
    vi.stubGlobal('document',new EventTarget())
  })
  afterEach(()=>{
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  it('retains a failed clear until a successful retry and releases listeners',()=>{
    const write=vi.fn().mockReturnValueOnce(false).mockReturnValue(true)
    const d=editorPending(()=>false,write)
    d.schedule()
    window.dispatchEvent(new Event('nkdb:flush'))
    expect(write).toHaveBeenCalledOnce()
    document.dispatchEvent(new Event('freeze'))
    d.dispose()
    window.dispatchEvent(new Event('pagehide'))
    vi.runAllTimers()
    expect(write).toHaveBeenCalledTimes(2)
  })
  it('preserves pending work on exception, but never persists guest edits',()=>{
    let guest=false
    const write=vi.fn().mockImplementationOnce(()=>{throw Error('storage')}).mockReturnValue(true)
    const d=editorPending(()=>guest,write)
    d.schedule()
    expect(d.flush).toThrow('storage')
    d.flush()
    d.schedule()
    guest=true
    d.flush()
    d.schedule()
    guest=false
    d.dispose()
    vi.runAllTimers()
    expect(write).toHaveBeenCalledTimes(2)
  })
  it('groups typing and prevents a delayed push after undo or cancel',()=>{
    const push=vi.fn()
    const steps=editorHistory(push)
    steps.schedule()
    steps.schedule()
    steps.finish()
    steps.finish()
    steps.schedule()
    steps.cancel()
    vi.runAllTimers()
    expect(push).toHaveBeenCalledOnce()
  })
})
