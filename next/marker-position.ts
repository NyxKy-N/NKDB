// Board, minimap and editor run in distinct bundles. The marker itself
// owns its deferred position so removing it also releases the pending data.
type Marker=HTMLElement & {nkPendingPose?:{e:number,f:number,w?:number,h?:number}}
export const pendingPose=(el:Marker)=>el.nkPendingPose
export function deferPose(el:Marker,e:number,f:number,w?:number,h?:number){
  el.nkPendingPose={e,f,w,h}
}
export function clearPose(el:Marker){el.nkPendingPose=undefined}
export function mountPose(el:Marker,x:number,y:number){
  const pose=el.nkPendingPose
  if(!pose)return
  el.style.transform='translate('+x+'px,'+y+'px)'
  if(pose.w!==undefined)el.style.width=pose.w+'px'
  if(pose.h!==undefined)el.style.height=pose.h+'px'
  clearPose(el)
}
