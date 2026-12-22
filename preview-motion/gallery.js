const economy=navigator.hardwareConcurrency<=4||navigator.deviceMemory<=4
document.documentElement.toggleAttribute('data-nk-economy',economy)
const canvas=$('canvas'),stage=$('#stage')
let ctx=null,ratio2D=1
function begin2D(){
 if(!ctx){
  ctx=canvas.getContext('2d')
  ctx.imageSmoothingQuality='high'
  ctx.setTransform(ratio2D,0,0,ratio2D,0,0)
 }
 return ctx
}
let W,H,mx=0,my=0,px=0,py=0,time=0
function size(){
 W=stage.clientWidth;H=stage.clientHeight
 const d=Math.min(devicePixelRatio,2.5,4096/Math.max(W,H),Math.sqrt((economy?2.1e6:5e6)/(W*H)))
 if(canvas.width!==Math.round(W*d)||canvas.height!==Math.round(H*d)){
  ratio2D=d;canvas.width=Math.round(W*d);canvas.height=Math.round(H*d);ctx?.setTransform(d,0,0,d,0,0)
  if(ctx)ctx.imageSmoothingQuality='high'
 }
}
size();new ResizeObserver(size).observe(stage)
window.onpointermove=e=>{mx=e.clientX/W-.5;my=e.clientY/H-.5}
const cards=buildCovers(shots)
// Display the same cover textures until the worker has presented a frame.
// Avoid forcing a second full-screen GPU context during cold navigation.
let starting=true
const visibleCovers=new Set()
function initialCovers(){
 visibleCovers.clear()
 for(let i=planes.length-1;i>=0;i--){
  const q=planes[i]
  const sheet=cards[q.i%cards.length]
  if(visibleCovers.has(sheet))continue
  visibleCovers.add(sheet)
  if(!sheet.isConnected){
   sheet.className='starting-cover'
   sheet.setAttribute('aria-hidden','true')
   canvas.after(sheet)
  }
  if(sheet.hidden)sheet.hidden=false
  sheet.style.opacity=q.alpha
  sheet.style.transform='translate3d('+q.x+'px,'+q.y+'px,0) rotate('+q.rot+'rad) scale('+q.w*q.ratio/360+','+q.w*q.height/360+') translate(-50%,-50%)'
 }
 for(const sheet of cards)if(sheet.isConnected&&!visibleCovers.has(sheet))sheet.hidden=true
}
function endStart(){
 if(!starting)return
 starting=false
 visibleCovers.clear()
 for(const sheet of cards)sheet.remove()
}
function card(i,x,y,w,a=0,ratio=1,opacity=1,skew=0){
 if(w<1)return
 ctx.save();ctx.translate(x,y);ctx.rotate(a);ctx.transform(ratio,skew,0,1,0,0);ctx.globalAlpha=clamp(opacity)
 ctx.drawImage(cards[i%16],-w/2,-w*.61,w,w*1.22);ctx.restore()
}
// Cue points are in reference-video seconds. Scroll is reversible.
const scenes=all('section'), cues=[0,12.85,16.9,26.95,30,36,45,51,54]
const wallTitle=make('div',stage,'Explore<br>every angle|探索<br>每个视角|Esplora ogni<br>prospettiva')
wallTitle.id='wallTitle'
const effects=make('div',stage)
effects.id='effects'
effects.hidden=true
const modes=make('div',effects)
const strength=make('label',effects)
make('span',strength,'Amount|强度|Intensità')
const slider=make('input',strength)
slider.type='range';slider.min=0;slider.max=100;slider.step=.1;slider.value=50
const amount=make('output',strength)
amount.textContent='50%'
let effect=1,selectedMode=1,manualMode=null,manualPower=null,wallProgress=0,held=false
function overridePower(){
 const value=Number(slider.value)
 manualPower={p:wallProgress,value}
 amount.value=Math.round(value)+'%'
}
slider.oninput=overridePower
slider.onpointerdown=()=>{held=true}
function releaseSlider(){if(held){held=false;overridePower()}}
window.addEventListener('pointerup',releaseSlider)
window.addEventListener('pointercancel',releaseSlider)
window.addEventListener('blur',releaseSlider)
function lensControls(p){
 wallProgress=p
 const rise=ease((p-.1)/.35),fall=ease((p-.55)/.35)
 let value=(50+50*rise)*(1-fall)
 if(manualPower){
  // Blend by distance from the input, never by wall-clock time or wheel count.
  const delta=p-manualPower.p
  const room=delta>0?(manualPower.p<.9?.9:1)-manualPower.p:manualPower.p-(manualPower.p>.1?.1:0)
  const f=held?0:ease(Math.abs(delta)/clamp(room,.0001,.13))
  value=mix(manualPower.value,value,f)
  if(f===1)manualPower=null
 }
 if(!held){
  const shown=String(Math.round(value*10)/10)
  if(slider.value!==shown)slider.value=shown
  const label=Math.round(value)+'%'
  if(amount.value!==label)amount.value=label
 }
 const mode=1+ease((p-.28)/.1)+ease((p-.59)/.1)
 if(manualMode){
  const f=ease((Math.abs(p-manualMode.p)-.08)/.07)
  effect=mix(manualMode.id,mode,f)
  if(f===1)manualMode=null
 }else effect=mode
 if(modeDrag)effect=modeDrag.value
 paintModes(effect)
}
const thumb=make('i',modes)
thumb.ariaHidden='true'
let modeDrag,metrics=[],lastThumb
const options=['Off|关闭|Off','Flare|光晕|Bagliore','Prism|色散|Prisma','Bend|弯曲|Curva'].map((title,id)=>{
 const button=make('button',modes,title)
 button.setAttribute('aria-pressed',String(effect===id))
 button.onclick=e=>{if(!e.detail)commitMode(id)}
 button.onkeydown=e=>{
  const delta={ArrowLeft:-1,ArrowRight:1}[e.key]
  if(!delta)return
  e.preventDefault()
  const next=clamp(id+delta,0,3)
  options[next].focus({preventScroll:true})
  commitMode(next)
 }
 return button
})
function measureModes(){
 metrics=options.map(b=>({x:b.offsetLeft,w:b.offsetWidth}))
 paintModes(effect)
}
const modeObserver=new ResizeObserver(measureModes)
options.forEach(b=>modeObserver.observe(b))
function paintModes(value){
 const selected=Math.round(value)
 if(selected!==selectedMode){
  selectedMode=selected
  options.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===selected)))
 }
 if(!metrics[0]?.w)return
 const i=Math.min(2,Math.floor(value)),f=value-i,a=metrics[i],b=metrics[i+1]
 const pose='translate3d('+mix(a.x,b.x,f)+'px,0,0) scaleX('+mix(a.w,b.w,f)/60+')'
 if(pose!==lastThumb)thumb.style.transform=lastThumb=pose
}
function commitMode(id){
 const start=motionOK()?getComputedStyle(thumb).transform:null
 thumb.getAnimations().forEach(a=>a.cancel())
 manualMode={p:wallProgress,id}
 effect=id
 paintModes(id)
 if(start&&start!=='none')thumb.animate([{transform:start},{transform:lastThumb}],{duration:320,easing:'cubic-bezier(.21,1.34,.4,1)'})
}
function scrub(e){
 if(!modeDrag||e.pointerId!==modeDrag.id)return
 const x=e.clientX-modeDrag.left
 const centers=modeDrag.centers
 let value=0
 for(let i=0;i<3;i++)value+=clamp((x-centers[i])/(centers[i+1]-centers[i]))
 modeDrag.value=effect=value
 paintModes(value)
}
modes.onpointerdown=e=>{
 if(modeDrag||e.button!==0||!e.isPrimary)return
 const index=options.indexOf(e.target)
 if(index<0)return
 options[index].focus({preventScroll:true})
 modes.setPointerCapture(e.pointerId)
 modeDrag={id:e.pointerId,index,x:e.clientX,left:modes.getBoundingClientRect().left,centers:metrics.map(m=>m.x+m.w/2),value:effect}
}
modes.onpointermove=e=>{
 if(modeDrag&&Math.abs(e.clientX-modeDrag.x)>3){
  modeDrag.moved=true
  thumb.getAnimations().forEach(a=>a.cancel())
 }
 if(modeDrag?.moved)scrub(e)
}
modes.onpointerup=modes.onlostpointercapture=e=>{
 if(modeDrag?.id!==e.pointerId)return
 const id=modeDrag.moved?Math.round(modeDrag.value):modeDrag.index
 modeDrag=null
 commitMode(id)
}
const tablet=make('div',$('#device'))
tablet.id='tablet'
make('img',tablet).src=shots[2].src
const device=$('#device')
// Reuse tiny gradient textures. Rasterizing a clipped CSS gradient for
// each newly visible 3D plane stalls some Windows compositor drivers.
function deviceMaterials(){
 const c=document.createElement('canvas')
 c.width=c.height=128
 const g=c.getContext('2d',{willReadFrequently:true})
 function paint(key,x,y,stops){
  const fill=g.createLinearGradient(0,0,x,y)
  for(const [at,color] of stops)fill.addColorStop(at,color)
  g.clearRect(0,0,128,128)
  g.fillStyle=fill
  g.fillRect(0,0,128,128)
  device.style.setProperty(key,'url('+c.toDataURL()+')')
 }
 paint('--metal-stem',0,128,[[0,'#4b4c57'],[.14,'#989aa6'],[.5,'#d1d2db'],[.8,'#b1b2bc'],[.93,'#e0e1e9'],[1,'#fafafd']])
 paint('--metal-foot',128,16,[[0,'#a4a4b3'],[.25,'#edeef3'],[.8,'#d1d1dc'],[1,'#999ca8']])
 paint('--glass-light',137,46,[[.24,'#fff0'],[.52,'#ffffff38'],[.67,'#fff0']])
}
deviceMaterials()
const monitor=$('#phone')
monitor.id='monitor'
for(const item of [monitor,tablet]){
 const glass=make('div',item);glass.className='glass'
 const camera=make('i',item);camera.className='camera'
}
make('div',monitor).className='stand'

let lens=null
translate()
const headline=$('h1:last-of-type')
const words=[['real','work','live'],['动起来','跑起来','连起来'],['reale','vivo','utile']]
let wordKey=''
function typeHeadline(still){
 const t=still?0:time/3.3
 const index=Math.floor(t)%3,f=t%1
 const word=words[lang][index]
 const count=Math.ceil(word.length*(still?1:Math.min(1,(1-f)*4,t<1?1:f*4)))
 const key=lang+':'+index+':'+count
 if(key===wordKey)return
 wordKey=key
 // Keep the line break and styled run stable while the last word changes.
 const term=headline.querySelector('.accent-word,.hero-term')
 const part=word.slice(0,count)
 term.textContent=lang===1?'（'+part+'）':part
}
const mix=(a,b,f)=>a+(b-a)*f
function ease(t){t=clamp(t);return t*t*(3-2*t)}
let impulse=0,velocity=0,sec=0,current=-1,auto=-1,form=0
const ramp=(a,b)=>ease((sec-a)/(b-a))
const tau=Math.PI*2
// Slow-wheel reference in seconds. Smooth the rate at each chapter so a
// single notch never picks up a different speed at a section boundary.
const timing=[[0,0],[4,6],[5.8,14],[6.9,22],[9,36],[10,43],[12.85,57],[14.7,77],
 [16.9,92],[23.8,150],[26.95,168],[28.3,178],[35,217],[37.1,232],[42,251],
 [48.5,283],[51,291],[52.4,296],[56,306]]
const rates=timing.slice(1).map(([x,y],i)=>(y-timing[i][1])/(x-timing[i][0]))
const slopes=timing.map((_,i)=>i===0?rates[0]:i===rates.length?rates[i-1]:2/(1/rates[i-1]+1/rates[i]))
function baseScrollAt(t){
 const i=Math.max(0,timing.findLastIndex(([x])=>t>x))
 const [x,y]=timing[i],dx=timing[i+1][0]-x,u=clamp((t-x)/dx)
 return y+dx*(rates[i]*ease(u)+u*(1-u)*((1-u)*slopes[i]-u*slopes[i+1]))
}
// Keep the physical distance of every other cue identical. Ease only the
// extra space at the joins, keeping the centre of the wall easy to scrub.
const wallExtra=()=>300*306/(mobile.matches?1340:1520)-19
let extra=wallExtra()
function scrollAt(t){
 const u=clamp((t-37.1)/4.9)
 return baseScrollAt(t)+extra*ease(u)
}
let lengthInCues=scrollAt(56)
mobile.addEventListener('change',()=>{
 extra=wallExtra();lengthInCues=scrollAt(56);lastFraction=-1;heroFraction=heroBoundary()
})
const heroFadeEnd=4.9,heroSceneEnd=9
const heroBoundary=()=>scrollAt(reduce.matches?heroSceneEnd:heroFadeEnd)/lengthInCues
let heroFraction=heroBoundary()
reduce.addEventListener('change',()=>{heroFraction=heroBoundary();showNav()})
let lastFraction=-1,lastSeconds=0
function secondsAt(f){
 if(lastFraction===f)return lastSeconds
 lastFraction=f
 let lo=0,hi=56
 for(let j=0;j<24;j++){
  const t=(lo+hi)*.5
  if(scrollAt(t)<f*lengthInCues)lo=t;else hi=t
 }
 return lastSeconds=(lo+hi)*.5
}
// Initial bearings and radii measured from the 416 × 312 reference frame.
const referenceOffsets=[
 [-48,22],[55,5],[-34,-54],[-4,69],[56,-53],[-91,2],[72,68],[-16,-102],
 [-78,84],[121,-14],[-108,-81],[94,-136],[-155,69],[167,69],[186,-121]
]
const deck=Array.from({length:64},(_,i)=>{
 const offset=referenceOffsets[i]
 const bearing=offset?Math.atan2(offset[1],offset[0]):2.72-i*tau*25/64
 const radius=offset?Math.hypot(...offset)/312:.16*Math.exp(i*.096)
 return {i,bearing,radius,flex:0,speed:0}
})
// Keep moving through the deck until the scroll takes over. Freeze the
// phase before the gathering so wrapping never changes an in-flight pose.
let drift=0
const orbitLife=.096*64
function idlePose(q,small,scale){
 const phase=(Math.log(q.radius/.14)+drift)%orbitLife
 const radius=.14*Math.exp(Math.min(phase,1.97))
 const near=ease((radius-.42)/.37)
 const far=1-ease((radius-.144)/.114)
 const t=radius*scale
 const a=q.bearing+.034*Math.sin(time*.49+q.i)+px*.032
 const lateral=(radius-.29)*.21
 q.x=W*.5+Math.cos(a)*t*(small?1:W/H*.75)+W*px*lateral
 q.y=H*(small?.58:.5)+Math.sin(a)*t*(small?.81:1)+H*py*lateral
 q.w=scale*(small?.104:.075)*(1+radius*1.25)
 q.rot=.72*Math.sin(a*2.7+time*.29)+.15*Math.sin(q.i*.77+time*.69)
 const flip=time*.54+q.i*1.873
 q.yaw=Math.sin(flip)
 q.pitch=Math.cos(flip*.83+a)
 q.ratio=1-.79*Math.pow(Math.abs(q.yaw),6)
 q.height=1-.57*Math.pow(Math.abs(q.pitch),8)
 q.focus=clamp(far+near)
 q.alpha=ease(phase/.33)*(1-ease((phase-1.65)/.3))
 if(small)q.alpha*=ease((q.y/H-.368)/.093)*ease((.8-q.y/H)/.11)
 else{
  // Cards pass behind the type. Soften contrast there without breaking the trajectory.
  const side=Math.abs(q.x/W-.5)
  const title=ease((side-.08)/.12)*ease((.385-q.y/H)/.11)*ease(q.y/H/.135)
  const caption=ease((q.y/H-.715)/.13)*ease((.31-side)/.1)
  q.alpha*=1-.59*Math.max(title,caption)
 }
 q.depth=radius
}
const planes=[]
// Signed spring response. Small impulses bend the sheet; reversal releases
// the previous bend first. Integrate in short steps even on a slow frame.
function flexSheet(q,drive,dt){
 const frequency=11+q.i%7
 while(dt>0){
  const step=Math.min(.008,dt)
  q.speed+=((drive-q.flex)*frequency*frequency-1.14*frequency*q.speed)*step
  q.flex+=q.speed*step
  dt-=step
 }
 return q.flex
}
function gallery(small,dt,drive){
 const scale=Math.min(W,H),cx=W*(small?.5:.757),cy=H*(small?.72:.51)
 const radius=Math.min(W*(small?.38:.183),H*.29)
 planes.length=0
 for(let i=0;i<64;i++){
  const z=(i*13%31)/30,k=i>>3,lag=(i%9)*.055
  const a=i*2.39996+time*.061+sec*.055

  const source=deck[i]
  idlePose(source,small,scale)
  let {x,y,w,rot,ratio,depth,alpha}=source
  if(!alpha && sec<3.96){source.speed=source.flex=0;continue}
  const spring=reduce.matches?0:flexSheet(source,drive,dt)
  if(reduce.matches)source.speed=source.flex=0
  function pose(f,X,Y,S,A,R,D,O=1){
   x=mix(x,X,f);y=mix(y,Y,f);w=mix(w,S,f);rot=mix(rot,A,f);ratio=mix(ratio,R,f);depth=mix(depth,D,f);alpha=mix(alpha,O,f)
  }
  // Assign the scattered covers to consecutive slots along a spiral.
  const slot=(i*23)%64, order=slot/63
  const fold=ramp(3.96+order*.97,5.61+order*.9)
  const ripple=spring*.46+source.speed*.036
  const tail=1-fold
  const b=slot*tau/64+time*.061+sec*.28+tail*1.63-ripple*.062
  const co=Math.cos(b),sn=Math.sin(b)
  const ring=scale*(.233+.116*ramp(6.65,9.65))*(1+tail*.82)
  const sweep=scale*tail*.68
  const lift=scale*.027*Math.sin(b*2+time*.38)
  const flight=ease(fold*1.3)
  pose(flight,W*.5+ring*sn+sweep*Math.cos(b),H*.51+ring*co*.26+lift-sweep*Math.sin(b),ring*(.76+.15*co)*(1-.36*tail),-.06*sn+tail*.51,.035+.85*Math.abs(sn),co)
  // Invisible covers enter edge-first, avoiding an opaque flash mid-flight.
  alpha*=mix(ease((fold-.18)/.58),1,ease(source.alpha/.15))
  const dx=slot%8-3.5,dy=(slot>>3)-3.5,sz=small?W*.225:Math.max(W*.121,H*.164)
  const pan=(sec-12)*.30
  const tilt=(-dx*.44+dy*.93)+pan
  const perspective=1/(1-clamp(tilt*.073,-.5,.48))
  const grid=ramp(6.9+order*2.96,8.62+order*2.68)
  const unfold=ramp(8.35,11.32)
  const gx=W*mix(.5,small?.5:.24,unfold)+(dx*.91+dy*.51)*sz*perspective*(.61+.39*unfold)
  const gy=H*mix(.18,small?.82:.5,unfold)+tilt*sz*perspective*(.26+.54*unfold)
  const foldArc=Math.sin(grid*Math.PI)
  pose(grid,gx,gy,sz*perspective*mix(.48,.84,unfold),-.34+dy*.012,1,tilt)
  y-=scale*.128*foldArc
  ratio*=1-.44*foldArc
  const skew=.13*sn*fold*(1-grid)
  const angle=i*tau/14+time*.32+sec*.35+px*.35,c=Math.cos(angle)
  const gather=ramp(13.28+order*1.68,15.08+order*1.37)
  pose(gather,cx+radius*Math.sin(angle),cy+radius*(.29*c-.13*Math.sin(angle)),radius*(.39+.13*c),-.12,Math.max(.06,Math.abs(c)),c,i<14?1:0)
  if(sec>=16){
   const f=form*ramp(16,16.55)
   const spin=i*tau/22+time*.21
   pose(ease(f),cx+radius*Math.sin(spin)*(i<22?.88:.51),cy+radius*Math.cos(spin)*(i<22?.88:.51),radius*(i<22?.235:.17),-i*tau/22-Math.sin(time*.4)*.3,1,c,i<36?1:0)
   pose(ease(f-1),cx+radius*(dx*.37+px*.65),cy+radius*(dy*.45+py*.6),radius*.328,0,1,k)
   pose(ease(f-2),cx+radius*Math.sin(a)*z*1.18,cy+radius*Math.cos(a)*z*1.25,radius*(.05+.49*(1-z)**4),.15*Math.sin(a),1,1-z)
   const trail=ramp(23.8+lag,25.3+lag)
   pose(trail,cx+radius*Math.cos(i*.32+time)*.56,cy+radius*Math.sin(i*.32+time)*.68,radius*.53,i*.04,1,i,i<10?1:0)
   const stack=ramp(25+lag,26.8+lag)
   pose(stack,W*.5+scale*.022*(i-4),H*(small?.68:.51)+Math.abs(i-4)*scale*.009,scale*.267,.074*(i-4),1,i,i<9?1:0)
   pose(ramp(27.5+lag,29.3+lag),W*.31,H*1.21,scale*.16,0,1,i,0)
  }
  if(alpha>.005&&x>-w*1.6&&x<W+w*1.6&&y>-w*1.6&&y<H+w*1.6){
   const q=deck[i],free=1-flight
   const yaw=free*.24*source.yaw+flight*(1-grid)*.27*co+.19*c*gather*(1-ease(form))
   const pitch=.23*source.pitch*free+grid*(1-gather)*(-.09-.12*foldArc)
   const height=mix(source.height,1,flight)-grid*(1-gather)*(.66-.52*unfold)-.4*foldArc
   const fringe=reduce.matches?0:free*(.004+.125*source.focus+.036*velocity)+.018*velocity
   // The centre leads, the corners trail. Keep a quiet curve at rest
   // and flatten the paper once the grid has settled.
   const settled=grid*(1-gather)
   const loose=(1-settled)*(1-ramp(25.5,27.5))
   const flutter=Math.sin(time*1.2+i*2.49)
   const turning=Math.sin(Math.PI*fold)+foldArc+Math.sin(Math.PI*gather)
   const face=.36+.64*ease(ratio/.42)
   const bend=reduce.matches?0:face*clamp(
    loose*(.043*flutter+.056*co*fold)+.095*turning*sn+
    spring*(.11+.045*flutter)*(1-.72*settled),-.205,.205)
   const twist=reduce.matches?0:face*clamp(
    loose*.036*Math.cos(i+time*.87)+.127*foldArc+.07*turning*flutter+
    spring*(.17-.09*settled),-.22,.22)
   const drag=loose*spring
   rot+=drag*.072*sn
   y+=w*drag*.085*(.5+z)
   const wave=reduce.matches?0:face*clamp((turning*.082+loose*.022)*Math.sin(i*.47+sec*2.4+time*.81)+ripple*.17,-.135,.135)
   Object.assign(q,{x,y,w,rot,ratio,alpha,depth,skew,yaw,pitch,height,fringe,bend,twist,wave})
   // Use one projection for all the flat covers so adjacent edges stay parallel.
   q.tiling=grid*unfold*(1-gather)
   if(q.tiling){
    q.gx=dx;q.gy=dy;q.pan=pan;q.unit=sz
    q.ox=W*(small?.5:.24)
    q.oy=H*(small?.82:.5)
   }
   planes.push(q)
  }
 }
 const clip=ramp(8.95,10.15)*(1-ramp(14.25,15.46))
 planes.sort((a,b)=>a.depth-b.depth)
 if(lens?.cards(planes,W,H,clip,small)){endStart();return}
 if(starting&&sec<3.96){initialCovers();return}
 endStart()
 begin2D()
 ctx.save()
 if(clip){ctx.beginPath();ctx.rect(0,small?H*.57*clip:0,small?W:W*(1-.5*clip),H);ctx.clip()}
 for(const q of planes){
  const bend=q.bend*(1-q.tiling)
  if(Math.abs(bend)<.012||q.w<38){
   card(q.i,q.x,q.y,q.w,q.rot,q.ratio,q.alpha,q.skew)
   continue
  }
  // With no WebGL, bend wider covers in short horizontal strips.
  const image=cards[q.i%16],h=q.w*1.22*q.height
  ctx.save()
  ctx.translate(q.x,q.y);ctx.rotate(q.rot);ctx.globalAlpha=clamp(q.alpha)
  ctx.transform(1,q.skew,0,1,0,0)
  for(let n=0;n<10;n++){
   const v=(n+.5)/10
   const x=q.w*(bend*(4*v*(1-v)-.55)-q.ratio*.5)
   ctx.drawImage(image,0,image.height*n/10,image.width,image.height/10,x,h*(n/10-.5),q.w*q.ratio,h/10+.55)
  }
  ctx.restore()
 }
 ctx.restore()
}
// Curve each vertical strip around the virtual camera, then flatten the wall.
function wall(){
 const f=ease(wallProgress/.1)*(1-ramp(41.8,42.95))
 if(lens?.wall(W,H,Math.max(0,sec-37.1)*.92,f,px,py,velocity,effect,Number(slider.value)/100))return
 begin2D()
 ctx.save();ctx.globalAlpha=f
 const power=ease(effect)*Number(slider.value)/100
 const prism=ease(effect-1),bend=ease(effect-2)
 const strength=power*(.65-.38*prism+.9*bend)
 ctx.fillStyle='#111016';ctx.fillRect(0,0,W,H)
 const step=Math.max(1,Math.ceil(W/1200)),width=Math.max(W*.34,H*.42)
 for(let x=0;x<W;x+=step){
  const u=(x-W/2)/W,curve=1+u*u*3*strength
  const s=(u+.88*strength*u*u*u)*W/width+sec*.57+px*.4
  const col=Math.floor(s),h=width*1.22*curve
  const travel=sec*.28*(col%2?1:-1)+py*.25
  const sy=travel-Math.floor(travel)
  const src=(s-col)*cards[0].width
  if(src>cards[0].width*.975)continue
  for(let row=-3;row<=2;row++){
   const y=H*.5+(row+sy)*h
   if(y<H&&y+h>0)ctx.drawImage(cards[(col*5+row-Math.floor(travel)+160)%16],src,0,Math.min(cards[0].width-src,step/width*cards[0].width*curve),cards[0].height,x,y,step+.1,h*.975)
  }
 }
 if(power>0&&bend<1){
  const light=ctx.createRadialGradient(W*(.5+px*.2),H*(.5+py*.2),0,W*.5,H*.5,Math.max(W,H)*.65)
  const split=prism*(1-bend)
  light.addColorStop(0,'transparent')
  light.addColorStop(.45,'rgba(244,178,255,'+(.21*power*(1-prism))+')')
  light.addColorStop(.66,'rgba(63,209,255,'+(.23*power*split)+')')
  light.addColorStop(1,'rgba(253,86,125,'+(.34*power*split)+')')
  ctx.fillStyle=light;ctx.fillRect(0,0,W,H)
 }
 ctx.restore()
}
const mainTrack=$('main'),heroTitles=all('#intro h1'),heroNotes=$('.notes'),navBar=$('header'),ticks=$('#ticks'),members=$('aside')
let trackHeight=mainTrack.offsetHeight
new ResizeObserver(()=>{
 // A seek during Lenis' debounced resize would otherwise be clamped to
 // the old document height (most noticeable moving a window to a 4K screen).
 trackHeight=mainTrack.offsetHeight
 lenis.resize()
}).observe(mainTrack)
let painting=false,lastWarp=''
function revealLibrary(still){
 for(const {line,words,begin,spread} of libraryWords){
  const step=spread/Math.max(1,words.length-1)
  for(let i=0;i<words.length;i++){
   const t=begin+step*i
   const f=still?1:ramp(t,t+.32)
   const word=words[i]
   if(word.progress===f)continue
   word.progress=f
   word.style.opacity=f
   word.style.transform=f===1?'none':'translate3d('+(.22*(1-f))+'em,'+(.55*(1-f))+'em,0)'
  }
  if(line.tagName==='A'){
   const f=still?1:ramp(begin,begin+.25)
   line.style.opacity=f
   line.inert=f<.5
  }
 }
}
// Avoid rasterising thousands of CSS gradients when the ER demo first
// appears. Keep a single transparent dot plane only around this scene.
function diagramGrid(){
 const layer=document.createElement('canvas')
 const tile=document.createElement('canvas')
 let needed=false,dpr=0,lastWidth=0,lastHeight=0
 layer.setAttribute('aria-hidden','true')
 layer.style.cssText='pointer-events:none;z-index:-1'
 const paint=()=>{
  if(!needed)return
  const w=diagram.clientWidth,h=diagram.clientHeight
  if(!w||!h)return
  const d=Math.min(dpr,2,4096/Math.max(w,h),Math.sqrt(4.2e6/(w*h)))
  const width=Math.max(1,Math.round(w*d)),height=Math.max(1,Math.round(h*d))
  if(layer.isConnected&&layer.width===width&&layer.height===height&&lastWidth===w&&lastHeight===h)return
  // Rasterise one cell at display density instead of tessellating thousands
  // of separate circles during the first frame of the demo.
  const pitch=19,step=Math.ceil(pitch*d)
  tile.width=tile.height=step
  const dot=tile.getContext('2d')
  if(!dot||dot.isContextLost?.())return release()
  dot.fillStyle='#cbc4d7'
  dot.beginPath()
  dot.arc(step/2,step/2,step/pitch,0,Math.PI*2)
  dot.fill()
  const c=layer.getContext('2d')
  if(!c||c.isContextLost?.())return release()
  const dots=c.createPattern(tile,'repeat')
  if(!dots)return release()
  layer.width=width;layer.height=height
  lastWidth=w;lastHeight=h
  c.scale(width/w*pitch/step,height/h*pitch/step)
  c.fillStyle=dots
  c.fillRect(0,0,w*step/pitch,h*step/pitch)
  diagram.style.backgroundImage='none'
  diagram.style.isolation='isolate'
  if(!layer.isConnected)diagram.prepend(layer)
 }
 const release=()=>{
  layer.remove()
  layer.width=layer.height=1
  diagram.style.removeProperty('isolation')
  diagram.style.removeProperty('background-image')
 }
 layer.addEventListener('contextlost',release)
 layer.addEventListener('contextrestored',paint)
 const resize=new ResizeObserver(paint)
 return scene=>{
  const near=scene>=4&&scene<=6&&!economy
  if(near===needed&&(!near||dpr===devicePixelRatio))return
  needed=near
  resize.disconnect()
  if(near){dpr=devicePixelRatio;resize.observe(diagram)}
  else release()
 }
}
const prepareGrid=diagramGrid()
function render(t,delta){
 const small=mobile.matches,still=reduce.matches
 // Chrome quantizes scrollY to physical pixels. Use the continuous Lenis
 // position for the stage, preserving native keyboard/touch and exact seeks.
 const y=lenis.isScrolling==='smooth'?lenis.animatedScroll:scrollY
 stage.classList.toggle("released",y>=trackHeight-H)
 if(y>=trackHeight){prepareGrid(-1);endStart();return}
 const prev=sec
 sec=secondsAt(clamp(y/(trackHeight-H)))
 velocity=mix(velocity,Math.min(1,Math.abs(sec-prev)*110/Math.max(1,delta)),1-Math.exp(-delta*.012))
 const n=[0,heroSceneEnd,14.7,25.6,28.3,35,42,49,52.4].findLastIndex(s=>sec>=s)
 prepareGrid(n)
 if(n!==current){

  scenes.forEach((el,i)=>{el.classList.toggle('active',i===n);el.inert=i!==n})
  current=n;auto=-1
 }
 const position=clamp((sec-(n===2?16:29))/(n===2?8.6:6))*3.999
 const k=auto>=0&&position>auto-.035&&position<auto+1.035?auto:Math.floor(position)
 if(k!==auto){auto=k;if(n===2)choose(k);if(n===4)selectStep(k)}
 if(!still){
  const elapsed=Math.min(delta,50)/1000
  time+=elapsed
  if(sec<3.96)drift+=elapsed*.157*(1-ramp(2.85,3.96))
  const follow=1-Math.exp(-delta*.004);px+=(mx-px)*follow;py+=(my-py)*follow}
 form=still?chosen:mix(form,chosen,1-Math.exp(-delta*.0044))
 const enter=[0,10.3,15.5,25.6,28.3,35,41.55,48.5,52][n]
 const leave=[heroFadeEnd,14.6,25.6,28.3,35,38.5,49.5,52.8,58][n]
 const start=n?ramp(enter,enter+(n===4?1.52:1.04)):1,end=ramp(leave-1.08,leave)
 const el=scenes[n]
 el.style.opacity=still||n===3?1:start*(1-end)
 if(n===4&&!still)el.style.opacity=ramp(28.3,29.8)
 if(n===5&&sec>37.1)el.style.opacity=1-ease((scrollAt(sec)-232)/((19+extra)*.1))
 if(n===0&&!still){
  const leaveHero=ramp(4,5.05)
  heroTitles.forEach((h,i)=>h.style.transform='translate3d('+((i?1:-1)*leaveHero*18)+'vw,'+(-leaveHero*6)+'vh,0)')
  heroNotes.style.transform='translateY('+leaveHero*12+'vh)'
 }
 el.style.transform=still?'none':n===3?'translateX('+(100-200*clamp((sec-25.6)/2.7))+'vw)':'translateY('+((1-start)*(n===4?60:16)-end*10)+'vh)'
 if(n===1){
  el.style.opacity=still?1:1-ramp(13.5,14.32)
  el.style.transform=still?'none':'translateY('+(-end*9)+'vh)'
  revealLibrary(still)
 }
 ticks.style.setProperty('--p',sec/56*100+'%')
 const warp=sec>37.1&&sec<42.95
 if(warp)lensControls(clamp((scrollAt(sec)-232)/(19+extra)))
 else if(manualPower||manualMode!==null){manualPower=manualMode=null;held=false}
 const needsCanvas=(!lens&&(sec<29.8||warp))||(lens?.pendingCards&&sec<29.8)
 const stamp=warp?[W,H,devicePixelRatio,sec,effect,slider.value,px.toFixed(3),py.toFixed(3),velocity.toFixed(3)].join('/'):''
 const redraw=!warp||stamp!==lastWarp
 lastWarp=stamp
 if(redraw&&(painting||needsCanvas))ctx?.clearRect(0,0,W,H)
 painting=needsCanvas
 if(n===0)typeHeadline(still)
 const dt=Math.min(delta,50)
 if(still||!dt||Math.abs(sec-prev)>.6)impulse=0
 else impulse=mix(impulse,Math.tanh((sec-prev)*655/dt),1-Math.exp(-dt/46))
 if(sec<29.8)gallery(small,dt/1000,impulse)
 else{endStart();if(!warp)lens?.hide()}
 wallTitle.style.opacity=warp?ease(wallProgress/.09)*(1-ease((wallProgress-.92)/.08)):0
 const visibleControls=warp&&sec<42
 if(effects.hidden===visibleControls)effects.hidden=!visibleControls
 if(visibleControls)effects.style.opacity=wallTitle.style.opacity
 if(warp&&redraw)wall()
 if(sec>34&&sec<35.9&&!still){
  const cross=ramp(34,35.9)
  for(const [index,alpha,offset] of [[4,1-cross,-cross],[5,cross,1-cross]]){
   const pane=scenes[index]
   pane.style.visibility='visible';pane.style.opacity=alpha
   pane.style.transform='translate3d(0,'+offset*68+'vh,0) scale('+(1-Math.abs(offset)*.12)+')'
  }
 }else{
  scenes[4].style.visibility='';scenes[5].style.visibility=''
 }
 if(sec>27.7&&sec<35.9)$('#screen').style.transform=still?'none':'perspective(1300px) rotateY('+px*6+'deg) rotateX('+(-py*5)+'deg) scale('+(.86+.14*ramp(28.5,30))+')'
 if(!still){
  for(const [index,from,to] of [[6,41.55,49.5],[7,48.5,52.8],[8,52,58]]){
   const pane=scenes[index],visible=sec>from&&sec<to
   pane.style.visibility=visible?'visible':''
   if(visible){
    const progress=ramp(from,from+.95),out=ramp(to-.95,to)
    pane.style.opacity=progress*(1-out)
    pane.style.transform='translate3d(0,'+((1-progress)*31-out*28)+'vh,0)'
   }
  }
 }
 const teamVisible=still?n===6:sec>41.55&&sec<49.5
 const clickable=teamVisible&&Number(team.style.opacity)>.35
 team.classList.toggle('active',clickable)
 if(team.inert===clickable)team.inert=!clickable
 if(!teamVisible&&demoStep>=0)showDemo(-1)
 if(teamVisible){
  members.style.transform=still?'none':'translateY('+((1-ramp(42,44))*70)+'vh) scale('+(1-.25*ramp(47,49))+')'
 }
 device.classList.toggle('previewing',sec>46&&sec<53)
 if(n===7||(!still&&sec>48.5&&sec<52.8)){
  const turn=still?1:ramp(48.4,51.15)
  const open=still?1:ramp(48.7,50.65)
  const drift=still?0:px*4
  const settle=still?0:ramp(51.5,52.8)
  const angle=-5-(1-turn)*35+drift+settle*7
  tablet.style.transform='perspective(1200px) translate3d('+((1-turn)*88+drift-settle*25)+'%, '+((1-turn)*21+py*3+settle*8)+'%, 0) rotateY('+((1-turn)*-54-9-drift)+'deg) rotateZ('+(4+7*(1-turn))+'deg)'
  monitor.style.transform='translate(-50%,-50%) perspective(1500px) rotateY('+angle+'deg) rotateX('+((1-open)*-8-py*3)+'deg)'
  monitor.style.setProperty('--glint', (turn*164-113+px*14)+'%')
  tablet.style.setProperty('--glint', (turn*162-115-px*23)+'%')
 }
 if(sec>44)prepareReel()
 else if(reel&&sec<40){
  reel.remove()
  reel.width=reel.height=1
  reel=null
  thumbnails.length=0
 }
 if(reel)reel.hidden=sec<52
 if(sec>=52){
  const f=ramp(52,53.5)
  const w=mix(Math.min(W*.58,H*.85),Math.min(W*(small?.79:.37),H*.62),f),h=w*(.64-.09*f)
  reel.style.transform='translate3d('+W*mix(.45,small?.5:.76,f)+'px,'+H*(.51+(small?.22:0)*f)+'px,0) translate(-50%,-50%) scale('+w/800+','+h/440+')'
  reel.style.opacity=f
  const c=reel.getContext('2d')
  c.fillStyle='#121116';c.fillRect(0,0,800,440)
  c.save();c.translate(400,220);c.scale(1,.55*w/h);c.rotate(.3)
  for(let i=0;i<24;i++){
   const a=time*.42+i*tau/24+sec*.65
   const span=100*Math.max(.08,Math.abs(Math.cos(a)))
   c.drawImage(thumbnails[i%16]||cards[i%16],304*Math.sin(a)-span/2,96*Math.cos(a)-61,span,122)
  }
  c.restore()
 }
}
// The small closing loop never needs a full-viewport back buffer. Resample
// the covers once, before the hardware transition, instead of on every frame.
let reel
const thumbnails=[]
function prepareReel(){
 const ratio=economy?1:Math.min(2,Math.max(1,Math.ceil(W*devicePixelRatio/1200)))
 if(!reel){
  reel=document.createElement('canvas')
  reel.hidden=true
  reel.setAttribute('aria-hidden','true')
  reel.style.cssText='width:800px;height:440px;border-radius:26px;pointer-events:none'
  canvas.after(reel)
 }
 if(reel.width!==800*ratio){
  reel.width=800*ratio;reel.height=440*ratio
  reel.getContext('2d',{alpha:false}).scale(ratio,ratio)
  thumbnails.length=0
 }
 // No CPU readback or burst of sixteen canvas allocations in a scroll tick.
 // Direct seeks can use the existing full cover until its tile is ready.
 if(thumbnails.length<cards.length){
  const tile=document.createElement('canvas')
  tile.width=100*ratio;tile.height=122*ratio
  tile.getContext('2d',{alpha:false}).drawImage(cards[thumbnails.length],0,0,tile.width,tile.height)
  thumbnails.push(tile)
 }
}
let burst=0,lastNotch=0,lastDirection=0
let launching=false
const lenis=new Lenis({
 lerp:.078,smoothWheel:!reduce.matches,
 virtualScroll(input){
  if(reduce.matches||input.event.type!=='wheel')return
  // Scale by actual track length, including the live workspace.
  if(!input.deltaY)return
  const mag=Math.abs(input.deltaY)
  const notch=clamp(lenis.limit/1000,12,42)
  const now=performance.now(),dir=Math.sign(input.deltaY)
  if(dir!==lastDirection){lastNotch=0;burst=0}
  lastDirection=dir
  if(mag<=notch){lastNotch=0;return}
  // Discrete wheels report 100 or 120 pixels per notch in Chrome. A
  // sustained spin accelerates; leave fine trackpad deltas unscaled.
  const physical=mag*devicePixelRatio
  const discrete=Math.abs(physical-100)<.5||Math.abs(physical-120)<.5
  if(mag>=80||discrete){
   const elapsed=now-lastNotch
   burst=!lastNotch||elapsed>175?0:clamp(burst+(115-elapsed)/180,-.1,1)
   lastNotch=now
   const steps=discrete?1:clamp(mag/120,1,4)
   input.deltaY=Math.sign(input.deltaY)*notch*steps*(1+3.4*Math.max(0,burst))
  }else{
   input.deltaY=Math.sign(input.deltaY)*(notch+.32*(mag-notch))
  }
 }
})
// Use one bounded clock for scrolling and deformation. GPU setup, tab
// suspension or a long paint must not advance one of them by a whole beat.
let motionClock=0
// Avoid repeatedly writing the same DOM transforms while the camera is at rest.
// Keep running the clock during typing, card motion, collaboration and the reel.
let lastStage='',stageDpr=devicePixelRatio
function stageIdle(){
 if(scrollY>=trackHeight&&!lenis.isScrolling&&stage.classList.contains('released')&&lastStage==='footer')return true
 if(scrollY>=trackHeight&&!lenis.isScrolling){lastStage='footer';return false}
 if(lenis.isScrolling||current<0||!reduce.matches&&(sec<29.8||sec>=52)||
    !reduce.matches&&Math.abs(mx-px)+Math.abs(my-py)>.0005||velocity>.0005||Math.abs(impulse)>.0005){
  lastStage=''
  return false
 }
 const stamp=[scrollY,W,H,devicePixelRatio,trackHeight,reduce.matches,lang,chosen,effect,slider.value,auto].join('/')
 if(lastStage===stamp)return true
 lastStage=stamp
 return false
}
function tickGallery(t,dt){
 if(document.hidden)return
 if(stageDpr!==devicePixelRatio){stageDpr=devicePixelRatio;size()}
 const step=Math.min(34,Math.max(0,dt))
 motionClock+=step
 lenis.raf(motionClock)
 if(!launching&&!stageIdle())render(t,step)
}
gsap.ticker.add(tickGallery)
// Track actual document movement, including inertia, touch and keyboard scroll.
// The scene ticker can be idle before the header needs to return.
let navTimer=0,navLast=0,navY=scrollY,highWater=scrollY
function dockZone(){
 return scrollY>=trackHeight-1&&dock.getBoundingClientRect().top<=innerHeight+96
}
function tuckNav(){
 clearTimeout(navTimer);navTimer=0
 navBar.classList.add('hide')
}
function showNav(){
 clearTimeout(navTimer)
 navTimer=0
 navBar.classList.remove('hide')
}
function settleNav(){
 const remaining=1500-(performance.now()-navLast)
 if(dockZone())return tuckNav()
 if(remaining>0)navTimer=setTimeout(settleNav,remaining)
 else showNav()
}
window.addEventListener('scroll',()=>{
 const y=scrollY
 if(y===navY)return
 const up=y<navY
 highWater=up?Math.max(navY,highWater):y
 navY=y
 if(dockZone()&&!navBar.classList.contains('open')&&!navBar.matches(':focus-within')){
  if(up&&highWater-y>36)showNav()
  else if(!up)tuckNav()
  return
 }
 // The hero is pinned. Its bounding rect stays on screen after it has faded.
 if(up||y<=(trackHeight-H)*heroFraction){
  if(navTimer||navBar.classList.contains("hide"))showNav()
  return
 }
 if(navBar.classList.contains('open')||navBar.querySelector(':is(:focus-visible,select:open)'))return
 navLast=performance.now()
 if(!navTimer){
  navBar.classList.add('hide')
  navTimer=setTimeout(settleNav,1500)
 }
},{passive:true})
window.addEventListener('pointermove',e=>{
 if(e.pointerType==='mouse'&&e.clientY<12&&navBar.classList.contains('hide'))showNav()
},{passive:true})
navBar.addEventListener('focusin',showNav)
window.addEventListener('pagehide',showNav)
function menu(open){
 $('header').classList.toggle('open',open)
 $('#burger').setAttribute('aria-expanded',open)
}
$('#burger').onclick=()=>menu(!$('header').classList.contains('open'))
document.addEventListener('keydown',e=>{if(e.key==='Escape')menu(false)})
// The dock and direct launch share a single, inert application behind the frame.
for(const link of [...all('[data-app]'),launch]){
 link.onclick=e=>openWorkspace(e,link.hash,link===launch?chosen:undefined)
}
function openWorkspace(e,path,index){
 const button=e.currentTarget
 if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey){
  if(button.tagName==='BUTTON')window.open(appURL+path,'_blank','noopener')
  return
 }
 e.preventDefault()
 if(launching)return
 launching=true
 lenis.stop()
 button.setAttribute('aria-busy','true')
 const animated=motionOK(),flight=index!==undefined
 const frame=window.frameElement
 const effects=[]
 const animate=(node,frames,duration)=>{
  const animation=node.animate(frames,{duration,easing:'cubic-bezier(.24,.76,.22,1)',fill:'forwards'})
  effects.push(animation)
  return animation.finished
 }
 let card,timeout
 async function expand(){
  const arrow=button.querySelector('.go-arrow')||launch.querySelector('.go-arrow')
  animate(arrow,[{transform:'none'},{transform:'translateX(6px)'},{transform:'none'}],235)
  animate(button,[{scale:'.96'},{scale:'1.018',offset:.65},{scale:'1'}],250)
  if(!flight)return
  card=document.createElement('img')
  card.alt=''
  card.className='launch-shot'
  card.src=shots[index].src
  document.body.append(card)
  const small=mobile.matches
  const w=Math.min(innerWidth*(small?.74:.39),innerHeight*.66)
  // Crop the preview to the viewport as it grows, never stretch its pixels.
  const aspect=shots[index].naturalWidth/shots[index].naturalHeight||1.6
  const width=Math.max(innerWidth,innerHeight*aspect),height=width/aspect
  card.style.width=width+'px'
  card.style.height=height+'px'
  card.style.left=(innerWidth-width)/2+'px'
  card.style.top=(innerHeight-height)/2+'px'
  const crop='inset('+(height-innerHeight)/2+'px '+(width-innerWidth)/2+'px round 0px)'
  const x=innerWidth*(small?0:.257),y=innerHeight*(small?.22:.01)
  const pose='translate3d('+x+'px,'+y+'px,0) perspective(1350px) rotateY(-15deg) rotateX(7deg) scale('+w/width+')'
  for(const node of all('#stage canvas,.tool:not(.hot)')){
   animate(node,[{translate:'0',opacity:1},{translate:node.matches('canvas')?'6vw':'-5vw',opacity:0}],245)
  }
  await animate(card,[{transform:pose,clipPath:'inset(0px 0px round '+24*width/w+'px)',opacity:0},
   {opacity:1,offset:.12},{transform:'none',clipPath:crop,opacity:1}],340)
 }
 async function enter(){
  try{
   const ready=hosted?host.prepare(path):Promise.resolve()
   const limit=new Promise((_,reject)=>{timeout=setTimeout(reject,12000)})
   await Promise.race([Promise.all([ready,!hosted&&animated&&expand()]),limit])
   clearTimeout(timeout)
   if(!hosted){location.assign(appURL+path);return}
   host.launch(path,button)
  }catch{
   clearTimeout(timeout)
   host?.cancel()
   effects.forEach(a=>a.cancel())
   card?.remove()
   if(frame){frame.style.opacity='';frame.style.transform=''}
   button.removeAttribute('aria-busy')
   launching=false
   lenis.start()
   loaded=requested=false
   const retry=make('a',document.body)
   retry.className='launch-retry pill'
   retry.textContent=['Retry opening workspace','重试打开工作区','Riprova ad aprire lo spazio'][lang]
   retry.href=appURL+path
   retry.target='_top'
   setTimeout(()=>retry.remove(),6000)
  }
 }
 enter()
}
function go(hash,instant=false){
 const index=scenes.findIndex(s=>'#'+s.id===hash)
 const target=index<0?(hash==='#get'?$('footer').offsetTop:0):(mainTrack.offsetHeight-H)*scrollAt(cues[index])/lengthInCues
 lenis.scrollTo(target,{immediate:instant||reduce.matches,duration:1.4})
 if(instant||reduce.matches)render(0,0)
 menu(false)
}
all('a[href^="#"]').forEach(a=>a.onclick=e=>{e.preventDefault();if(!hosted)history.pushState(null,'',a.hash);go(a.hash)})
window.onpopstate=()=>go(location.hash)
if(!reduce.matches){
 gsap.registerPlugin(ScrollTrigger)
 gsap.from('#downloads a',{y:70,opacity:0,stagger:.13,scrollTrigger:{trigger:'#downloads',start:'top 98%',end:'top 67%',scrub:true}})
 gsap.from('.end',{yPercent:25,scale:.82,transformOrigin:'left bottom',scrollTrigger:{trigger:'.end',start:'top bottom',end:'bottom bottom',scrub:true}})
}
window.addEventListener('pageshow',()=>{if(!location.hash&&scrollY===0)render(0,0)})
if(location.hash)requestAnimationFrame(()=>go(location.hash,true))
render(0,0)
// Paint the first scene before creating the GPU context and compiling shaders.
startRenderer(cards,canvas,shots,renderer=>{
 if(!renderer)endStart()
 lastStage=''
 lens=renderer
 lastWarp=''
})
const portal=make('a',$('footer'))
portal.id='portal'
portal.href=$('header .pill').href
make('span',portal,'Scroll to enter workspace\u00a0↓|继续下滑进入工作区\u00a0↓|Scorri per entrare nello spazio di lavoro\u00a0↓')
const meter=make('i',portal)
meter.ariaHidden='true'
new IntersectionObserver(([entry])=>portal.classList.toggle('in-view',entry.isIntersecting)).observe(portal)
translate()
const dock=make('div',document.body)
dock.id='dock'
const viewport=make('div',dock)
viewport.id='viewport'
const workspace=make(hosted?'div':'iframe',viewport)
workspace.title='NK.DB Workspace'
workspace.allow='fullscreen; clipboard-write'
workspace.inert=true
const back=make('button',viewport,'Back to preview|返回预览|Torna alla pagina')
back.className='return'
translate()
let loaded=false,requested=false,inside=false
function preload(){
 if(launching||requested)return
 requested=true
 function complete(){
  loaded=true
  updatePortal()
  viewport.classList.add('ready')
 }
 if(hosted)host.prepare().then(complete,()=>{requested=false;portal.target='_top';portal.onclick=null})
 else{workspace.onload=complete;workspace.src=portal.href}
}
new IntersectionObserver(entries=>{
 if(entries[0].isIntersecting)preload()
},{rootMargin:'75% 0px'}).observe(dock)
if(hosted)new IntersectionObserver(entries=>{
 if(entries[0].isIntersecting)host.preload().catch(()=>{})
},{rootMargin:'80% 0px'}).observe($('footer'))
function updatePortal(){
 if(launching)return
 // No footer position reads while the wheel is animating the gallery.
 if(!inside&&!signature.style.translate&&scrollY<trackHeight-2*H)return
 const rect=dock.getBoundingClientRect()
 const top=rect.top+(lenis.isScrolling==='smooth'?scrollY-lenis.animatedScroll:0)
 // The top-level viewport clips an embedded observer's root margin.
 // Start mounting before the first pixels of the dock come into view.
 if(hosted&&!requested&&rect.top<innerHeight*1.72)preload()
 if(top>innerHeight){
  if(signature.style.translate)signature.style.translate=""
  meter.style.removeProperty('--travel')
  if(inside){
   inside=false
   workspace.inert=true
   viewport.classList.remove('inside')
  }
  return
 }
 const distance=Math.max(1,rect.height-innerHeight)
 const progress=clamp(-top/distance)
 const z=reduce.matches?1:ease(progress)
 const reveal=ease(clamp(1-top/innerHeight))
 if(!reduce.matches)signature.style.translate="0 "+(-24*reveal)+"px"
 const scale=reduce.matches?1:.78+.055*reveal+.165*z
 meter.style.setProperty('--travel',String(reveal))
 const rise=rect.top>0?-.165*innerHeight*(1-reveal):0
 if(hosted&&loaded){
  viewport.style.setProperty('--veil',String(1-z))
  host.reveal(scale,Math.max(0,top)+innerHeight*.065*(1-z),28*(1-z))
  if(progress>.999)host.enter()
  return
 }
 workspace.style.transform='translate3d(0,'+rise+'px,0) perspective(2200px) rotateX('+((1-reveal)*5)+'deg) scale('+scale+')'
 workspace.style.borderRadius=(24*(1-z))+'px'
 // At fractional DPR the sticky viewport may be rounded up or down by
 // a physical pixel when Chrome scrolls a focused button into view.
 const remaining=distance+top
 const active=loaded&&remaining<=(inside?8:1.5)/devicePixelRatio+1
 if(inside===active)return
 inside=active
 workspace.inert=!active
 viewport.classList.toggle('inside',active)
}
const signature=$('.end')
lenis.on('scroll',updatePortal)
window.addEventListener('resize',updatePortal)
workspace.addEventListener('load',()=>requestAnimationFrame(updatePortal))
portal.onclick=e=>{
 if(e.ctrlKey||e.metaKey||e.shiftKey)return
 e.preventDefault();preload()
 lenis.scrollTo('bottom',{duration:1.04*parseFloat(document.documentElement.style.getPropertyValue('--ui-rate')||1),immediate:reduce.matches})
}
back.onclick=()=>{
 workspace.blur()
 lenis.scrollTo(portal,{offset:-innerHeight*.65,duration:1.43,immediate:reduce.matches})
}
lenis.resize()
updatePortal()
if(hosted&&host.restoreScroll())lenis.scrollTo(host.restoreScroll(),{immediate:true})
host?.ready()
