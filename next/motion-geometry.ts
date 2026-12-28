// One interpolation weight for translation and scale preserves the world
// position under a fixed zoom anchor, in either direction.
export function cameraFraction(start:number,end:number,phase:number){
  if(phase<=0)return 0
  if(phase>=1)return 1
  if(!(start>0&&end>0)||start===end)return phase
  const ratio=end/start
  if(!Number.isFinite(ratio)||ratio<=0||ratio===1)return phase
  return Math.expm1(Math.log(ratio)*phase)/(ratio-1)
}

export function menuDuration(height:number,closing=false){
  const opening=200+Math.round(Math.min(40,Math.max(0,height)/10))
  return closing?Math.round(opening*.72):opening
}

// Normalize wheel notches and high-resolution trackpad deltas across editors.
export function wheelStep(e:WheelEvent){
  const stepped=e.deltaMode!==0||Math.abs(e.deltaY)>=60
  const delta=stepped?Math.sign(e.deltaY):e.deltaY/(e.ctrlKey?16:60)
  return {stepped,factor:1.12**(-delta)}
}
