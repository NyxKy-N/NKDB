// The native range remains the keyboard and accessibility control.
export function scrub(handle:HTMLElement,input:HTMLInputElement){
  let drag:{id:number,x:number,initial:number}|undefined
  handle.classList.add('nk-scrub')
  handle.onpointerdown=e=>{
    if(e.button||!e.isPrimary||input.disabled)return
    e.preventDefault()
    input.focus({preventScroll:true})
    handle.setPointerCapture(e.pointerId)
    drag={id:e.pointerId,x:e.clientX,initial:input.valueAsNumber}
  }
  handle.onpointermove=e=>{
    if(!drag||drag.id!==e.pointerId)return
    const old=input.value
    input.valueAsNumber=drag.initial+Math.round((e.clientX-drag.x)/6)*(Number(input.step)||1)
    if(input.value!==old)input.dispatchEvent(new Event('input',{bubbles:true}))
  }
  handle.onlostpointercapture=()=>{
    if(!drag)return
    const changed=drag.initial!==input.valueAsNumber
    drag=undefined
    if(changed)input.dispatchEvent(new Event('change',{bubbles:true}))
  }
  handle.onclick=e=>e.preventDefault()
}
export function approach(t:number){
  return t>=1?1:1-(1+8*t)*Math.exp(-8*t)*(1-t*t)
}
