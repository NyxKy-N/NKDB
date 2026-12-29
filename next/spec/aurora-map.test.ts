import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest'
import {primeAuroraMap} from '../device-sync/aurora.js'

describe('save displacement preparation',()=>{
  const createElement=vi.fn()
  const supports=vi.fn(()=>true)
  const crest={x:720,y:450,centered:true}
  const dataset:{roomStatic?:string}={}
  beforeEach(()=>{
    vi.stubGlobal('window',{chrome:{},SVGFEDisplacementMapElement:class {},
      nkMotion:{enabled:()=>true,read:()=>({mode:'full'})}})
    vi.stubGlobal('document',{hidden:false,createElement,documentElement:{dataset,classList:{contains:()=>false}}})
    vi.stubGlobal('CSS',{supports})
    vi.stubGlobal('matchMedia',()=>({matches:false}))
    vi.stubGlobal('innerWidth',1440)
    vi.stubGlobal('innerHeight',900)
  })
  afterEach(()=>{
    delete dataset.roomStatic
    vi.clearAllMocks()
    vi.unstubAllGlobals()
  })
  it('caches the exact slope and direction without creating a DOM or canvas surface',()=>{
    primeAuroraMap(crest)
    primeAuroraMap(crest)
    expect(supports).toHaveBeenCalledOnce()
    primeAuroraMap({x:20,y:25})
    primeAuroraMap({x:45,y:40})
    expect(supports).toHaveBeenCalledTimes(2)
    // Switching back reuses the first mapping. The geometry is unchanged.
    const exp=vi.spyOn(Math,'exp')
    try{
      primeAuroraMap(crest)
      primeAuroraMap({x:45,y:40})
      expect(exp).not.toHaveBeenCalled()
    }finally{exp.mockRestore()}
    supports.mockClear()
    vi.stubGlobal('innerWidth',1200)
    primeAuroraMap({x:45,y:40})
    expect(supports).toHaveBeenCalledOnce()
    expect(createElement).not.toHaveBeenCalled()
  })
  it('leaves static rooms and reduced-motion surfaces alone',()=>{
    vi.stubGlobal('innerWidth',1032)
    dataset.roomStatic='1'
    primeAuroraMap(crest)
    delete dataset.roomStatic
    vi.stubGlobal('matchMedia',()=>({matches:true}))
    primeAuroraMap(crest)
    expect(supports).not.toHaveBeenCalled()
    expect(createElement).not.toHaveBeenCalled()
  })
  it('keeps optional renderer failures out of persistence',()=>{
    vi.stubGlobal('innerWidth',1552)
    supports.mockImplementationOnce(()=>{throw Error('feature unavailable')})
    expect(()=>primeAuroraMap(crest)).not.toThrow()
    expect(supports).toHaveBeenCalledOnce()
    expect(createElement).not.toHaveBeenCalled()
  })
})
