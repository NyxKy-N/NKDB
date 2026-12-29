import {expect,it} from 'vitest'
import {towardMenu} from '../menu-aim'

for(const sign of [1,-1]){
  const p=(x:number,y:number)=>({clientX:x*sign,clientY:y})
  const start=p(24,18),edge={x:212*sign,top:-10,bottom:120}
  it('protects diagonal motion to either corner, direction '+sign,()=>{
    expect(towardMenu(start,start,p(122,69),edge)).toBe(true)
    expect(towardMenu(start,p(120,10),p(210,-8),edge)).toBe(true)
  })
  it('rejects leaving the cone, reversal and zero distance, direction '+sign,()=>{
    expect(towardMenu(start,start,p(40,70),edge)).toBe(false)
    expect(towardMenu(start,p(180,30),p(160,28),edge)).toBe(false)
    expect(towardMenu(p(212,0),start,p(212,2),edge)).toBe(false)
  })
}
