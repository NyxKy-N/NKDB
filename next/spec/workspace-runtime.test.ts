import {it,expect,vi} from 'vitest'
import {singleOwner} from '../workspace-runtime'

it('unmounts retired controls once and ignores delayed disposal from an earlier mount',()=>{
  const claim=singleOwner()
  const a=claim(),closed=vi.fn()
  a.signal.addEventListener('abort',closed)
  const b=claim()
  expect(closed).toHaveBeenCalledOnce()
  expect(a.signal.aborted).toBe(true)
  a.dispose()
  expect(b.signal.aborted).toBe(false)
  const events=new EventTarget(),save=vi.fn()
  events.addEventListener('save',save,{signal:b.signal})
  events.dispatchEvent(new Event('save'))
  const c=claim()
  events.addEventListener('save',save,{signal:c.signal})
  events.dispatchEvent(new Event('save'))
  c.dispose()
  events.dispatchEvent(new Event('save'))
  expect(save).toHaveBeenCalledTimes(2)
})
