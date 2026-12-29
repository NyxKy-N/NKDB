import {expect,it} from 'vitest'
import {cameraFraction,menuDuration} from '../motion-geometry'
it('preserves the zoom anchor and uses equal ratios in both directions',()=>{
  for(const [a,b] of [[.25,4],[4,.25],[1,1],[1,1+Number.EPSILON]] as const){
    for(const phase of [0,.25,.5,.75,1]){
      const t=cameraFraction(a,b,phase)
      const scale=a+(b-a)*t
      const x=125-50*a+50*(a-b)*t
      expect(x+50*scale).toBeCloseTo(125,10)
      expect(scale).toBeCloseTo(a*(b/a)**phase,12)
      expect(cameraFraction(b,a,1-phase)).toBeCloseTo(1-t,10)
    }
  }
})
it('bounds menu travel before applying user speed',()=>{
  expect([0,200,600].map(h=>menuDuration(h))).toEqual([200,220,240])
  expect(menuDuration(600,true)).toBe(173)
})
