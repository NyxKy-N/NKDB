// Change the foreground when the moving pill covers each label's centre.
// Use theme tokens, never inverted framebuffer pixels. The offsets are in
// the marker's eased progress, including intermediate and reversed trips.
type Box=Pick<DOMRect,'x'|'y'|'width'|'height'>
export function selectionInk(group:HTMLElement,from:Box,to:Box,flight:Animation){
  const motion=window.nkMotion,timing=flight.effect?.getTiming()
  if(!motion||!timing||matchMedia('(forced-colors:active)').matches)return
  const vertical=Math.abs(to.y-from.y)>Math.abs(to.x-from.x)
  const start=vertical?'y':'x',size=vertical?'height':'width'
  const delta=to[start]-from[start],endDelta=delta+to[size]-from[size]
  const labels=Array.from(group.querySelectorAll<HTMLElement>(':scope > :is(a,button):not(:disabled)'),
    item=>({item,box:item.getBoundingClientRect()}))
  const inks:Animation[]=[]
  const idle='var(--nk-selection-rest,var(--ink))'
  // CSS animations put the per-segment easing on the first keyframe.
  const easing=(flight.effect as KeyframeEffect).getKeyframes()[0]?.easing
  for(const {item,box} of labels){
    const center=box[start]+box[size]/2-from[start]
    const crossings=[center/delta,(center-from[size])/endDelta].filter(t=>t>0&&t<1).sort((a,b)=>a-b)
    const points=[0,...crossings,1]
    const frames=points.map((offset,i)=>{
      const t=(offset+(points[i+1]??1))/2
      const covered=center>=delta*t&&center<=from[size]+endDelta*t
      return {offset,easing:'steps(1,end)','--nk-selection-ink':covered?'var(--accent-ink)':idle}
    })
    if(!frames.some(frame=>frame['--nk-selection-ink']==='var(--accent-ink)'))continue
    const a=motion.track(item.animate(frames,{duration:timing.duration,fill:'both',
      easing:easing&&easing!=='linear'?easing:timing.easing}))
    a.id='nk-selection-ink'
    if(flight.startTime!=null)a.startTime=flight.startTime
    inks.push(a)
  }
  const clear=()=>inks.forEach(a=>a.cancel())
  flight.finished.then(clear,clear)
}
