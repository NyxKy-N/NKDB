import {expect,it,vi} from 'vitest'
import {runBuiltin,type Builtin,type Capability} from '../../packages/plugin-sdk'
import {exportRaSvg} from '../vector-export'
import {executeComputeTask} from '../compute-worker'
import {sampleQuery,sampleDdl} from '../../packages/plugin-sdk/examples/local-tools'

it('executes the real designQT exporter and the parser preview without applying a model',async()=>{
  const {root,svg}=sampleQuery()
  expect(svg).toBe(exportRaSvg(root,'Example',{includeSchema:false}))
  expect(svg).toContain('Orders')
  expect(svg).not.toContain('<Orders>')
  const preview=await sampleDdl()
  expect(preview).toMatchObject({tables:[{name:'Ledger'}]})
  await expect(executeComputeTask('parse-ddl',{sql:''})).rejects.toThrow()
})

it('rejects mutable built-in containers and missing capabilities before invoking a plugin',()=>{
  const execute=vi.fn()
  const cmd:Builtin<unknown,void>={id:'fixture',version:1,requires:['model.import'],execute}
  const allowed=new Set<Capability>(['model.import'])
  for(const value of [new Date(0),new Map(),new Set(),new Uint8Array(0)]){
    expect(()=>runBuiltin(cmd,{value},allowed)).toThrow('Unsupported plugin snapshot')
  }
  expect(()=>runBuiltin({...cmd,requires:[]},{},allowed)).toThrow('Unavailable operation')
  expect(execute).not.toHaveBeenCalled()
})

it('honours cancellation while copying without invoking the command',()=>{
  const cancel=new AbortController()
  const execute=vi.fn(),dispose=vi.fn()
  const command:Builtin<unknown,void>={id:'sample',version:1,requires:['query.svg'],execute,dispose}
  const input={get value(){cancel.abort();return 1}}
  expect(()=>runBuiltin(command,input,new Set(['query.svg']),cancel.signal)).toThrow()
  expect(execute).not.toHaveBeenCalled()
  expect(dispose).toHaveBeenCalledOnce()
})

it('keeps a thenable alive through settlement and rejects delivery after cancellation',async()=>{
  const cancel=new AbortController(),dispose=vi.fn()
  const task=runBuiltin({id:'sample',version:1,requires:['model.import'],dispose,
    execute:()=>({then:(resolve:(value:string)=>void)=>resolve('ready')})},
    {},new Set(['model.import']),cancel.signal)
  expect(dispose).not.toHaveBeenCalled()
  cancel.abort()
  await expect(Promise.resolve(task)).rejects.toMatchObject({name:'AbortError'})
  expect(dispose).toHaveBeenCalledOnce()
})
