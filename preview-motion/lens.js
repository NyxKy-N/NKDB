// A single texture atlas and WebGL layer serve both the flying covers and lens.
// Keep the canvas in the compositor instead of reading it back through Canvas2D.
function makeRenderer(cards,surface,screen){
 const gl=surface.getContext('webgl',{alpha:true,antialias:false,depth:false})
 if(!gl)return null
 const vertex=`
 attribute vec4 position;
 attribute vec4 tile;
 attribute vec2 optical;
 varying vec4 v;
 varying vec2 effect;
 void main(){
  gl_Position=position;
  v=tile;effect=optical;
 }`
 const derivatives=gl.getExtension('OES_standard_derivatives')
 const explicit=derivatives&&gl.getExtension('EXT_shader_texture_lod')
 const aniso=gl.getExtension('EXT_texture_filter_anisotropic')||gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic')
 const fragment=(derivatives?'#extension GL_OES_standard_derivatives : enable\n':'')+
 (explicit?'#extension GL_EXT_shader_texture_lod : enable\n':'')+`
 precision highp float;
 varying vec4 v;
 varying vec2 effect;
 uniform sampler2D atlas;
 uniform vec4 motion;
 uniform float aspect,velocity;
 uniform vec2 control;
 uniform bool wall;
 vec2 coords(float id,vec2 f){
  return (vec2(mod(id,4.),floor(id*.25))+clamp(f,.006,.994))*.25;
 }
 vec3 pattern(vec2 q){
  ${explicit?'vec2 dx=dFdx(q)*.25,dy=dFdy(q)*.25;':''}
  float col=floor(q.x);
  q.y+=motion.x*mix(-.36,.36,mod(col,2.));
  float id=mod(col*5.+floor(q.y),16.);
  vec2 local=fract(q);
  vec2 d=min(local,1.-local);
  float aa=${explicit?'clamp(max(length(dx),length(dy))*2.,.0004,.01)':'.002'};
  float mask=smoothstep(.013-aa,.013+aa,min(d.x,d.y));
  return mix(vec3(.065,.052,.082),${explicit?'texture2DGradEXT(atlas,coords(id,local),dx,dy)':'texture2D(atlas,coords(id,local))'}.rgb,mask);
 }
 void main(){
  if(!wall){
   float id=floor(v.z+.5);
   vec2 local=v.xy;
   vec2 d=abs(local-.5)-.482;
   float edge=length(max(d,0.))+min(max(d.x,d.y),0.)-.018;
   float aa=${derivatives?'clamp(fwidth(edge)*1.1,.0006,.03)':'.004'};
   float a=v.w*(1.-smoothstep(-aa,.0,edge));
   vec2 shift=(local-.5)*effect.x*.85;
   vec2 uv=coords(id,local);
   float blur=clamp(effect.x*7.-.12,0.,.58);
   vec3 c=texture2D(atlas,uv,blur).rgb;
   if(effect.x>.002){
    c.r=texture2D(atlas,coords(id,local+shift),blur).r;
    c.b=texture2D(atlas,coords(id,local-shift),blur).b;
    vec2 b=shift.yx*vec2(-.6,.6);
    c=mix(c,.5*(texture2D(atlas,coords(id,local+b),blur).rgb+texture2D(atlas,coords(id,local-b),blur).rgb),.27);
   }
   float sheen=1.-smoothstep(0.,.19,abs(local.x+.34*local.y-.64+effect.y));
   c+=.14*sheen*abs(effect.y)+.07*smoothstep(-.023,-.01,edge);
   gl_FragColor=vec4(c*a,a);
   return;
  }
  vec2 p=(v.xy-.5)*vec2(aspect,1.);
  float t=motion.x;
  vec2 r=p-motion.zw*.42;
  float r2=dot(r,r);
  float wave=sin(t*2.35-.85);
  float mode=control.x;
  float power=smoothstep(0.,1.,mode)*control.y*motion.y;
  // The lens opens and then inverts while the central sheet stays legible.
  float focus=sin(t*1.71+.35);
  float prism=smoothstep(1.,2.,mode),curved=smoothstep(2.,3.,mode);
  float bend=power*mix(mix(.33+.62*wave+.2*velocity,.22,prism),1.12,curved);
  vec2 ray=p+r*bend*(min(r2,.99)-.44*exp(-6.*r2));
  ray.x+=.10*sin(t*2.35)*r.y*r.y*power;
  ray+=r*power*(.44*focus+.11*velocity)*smoothstep(.012,.19,r2)*exp(-2.2*r2);
  ray.y+=r.x*r.y*wave*.24*power;
  vec2 q=ray*vec2(2.02,1.65)+vec2(t*.48,.18);
  float rim=smoothstep(.07,.6,r2);
  vec2 fringe=r*(.002+(.026+.017*focus)*rim+.018*velocity)*power*mix(mix(1.,2.45,prism),.08,curved);
  vec3 c=pattern(q);
  if(power>.01 && curved<1.){
   c.r=mix(pattern(q+fringe).r,c.r,curved);
   c.b=mix(pattern(q-fringe).b,c.b,curved);
  }
  if(mode>.5&&prism<1.){
   float glow=exp(-14.*abs(length(r)-.55));
   c+=power*glow*(1.-prism)*vec3(.105,.064,.13);
  }
  float opacity=motion.y;
  gl_FragColor=vec4(c*(1.-.12*rim)*opacity,opacity);
 }`
 const program=gl.createProgram()
 for(const [type,src] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
  const shader=gl.createShader(type)
  gl.shaderSource(shader,src);gl.compileShader(shader)
  gl.attachShader(program,shader);gl.deleteShader(shader)
 }
 gl.linkProgram(program)
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))return null
 gl.useProgram(program)
 // A shared 8 × 10 tessellation lets the leading and trailing edges lag
 // independently. The first six indices remain a quad for the full-screen lens.
 const nx=8,ny=10,points=(nx+1)*(ny+1),perCard=nx*ny*6
 const vertices=new Float32Array(64*points*10)
 const indices=new Uint16Array(6+64*perCard)
 indices.set([0,1,2,2,1,3])
 const mesh=[]
 for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){
  const u=i/nx,v=j/ny
  mesh.push({u,v,dx:u-.5,dy:v-.5,bow:4*v*(1-v),curl:4*u*(1-u),fold:Math.sin(v*Math.PI*2),cross:Math.sin(u*Math.PI*2)})
 }
 let cursor=6
 for(let k=0;k<64;k++)for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
  const n=k*points+j*(nx+1)+i
  indices.set([n,n+1,n+nx+1,n+nx+1,n+1,n+nx+2],cursor)
  cursor+=6
 }
 gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer())
 gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW)
 gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer())
 gl.bufferData(gl.ARRAY_BUFFER,vertices.byteLength,gl.DYNAMIC_DRAW)
 for(const [name,count,offset] of [['position',4,0],['tile',4,16],['optical',2,32]]){
  const a=gl.getAttribLocation(program,name)
  gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,count,gl.FLOAT,false,40,offset)
 }
 gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
 const target=gl.TEXTURE_2D
 const maxSide=gl.getParameter(gl.MAX_TEXTURE_SIZE)
 const filter=aniso?Math.min(4,gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)):1
 function allocate(tile){
  const texture=gl.createTexture()
  gl.bindTexture(target,texture)
  for(const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(target,key,gl.CLAMP_TO_EDGE)
  gl.texParameteri(target,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
  gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
  if(aniso&&!screen.economy)gl.texParameterf(target,aniso.TEXTURE_MAX_ANISOTROPY_EXT,filter)
  gl.texImage2D(target,0,gl.RGBA,tile*4,tile*4,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
  return texture
 }
 function upload(card,i){
  gl.texSubImage2D(target,0,i%4*card.width,(i>>2)*card.height,gl.RGBA,gl.UNSIGNED_BYTE,card)
  card.close?.()
 }
 let active,upgrade=false
 // Rasterise one vector tile at a time. Never bind an incomplete atlas to a draw.
 function refine(shots,labels){
  let pending,i=0
  function done(){
   if(pending)gl.deleteTexture(pending)
   gl.bindTexture(target,active)
   for(const image of shots)image.close?.()
  }
  function tile(){
   if(typeof document!=='undefined'&&document.hidden){
    document.addEventListener('visibilitychange',tile,{once:true});return
   }
   if(gl.isContextLost()){done();return}
   try{
    if(!pending)pending=allocate(1024)
    else gl.bindTexture(target,pending)
    const sheet=buildCovers(shots,1024,labels,i)[i]
    upload(sheet,i++)
    sheet.width=sheet.height=1
    if(i===16){
     gl.generateMipmap(target)
     if(gl.getError()===gl.NO_ERROR){
      gl.deleteTexture(active);active=pending;pending=null
      screen.refined?.()
     }
     done()
    }else{
     gl.bindTexture(target,active)
     if(typeof requestIdleCallback==='function')requestIdleCallback(tile,{timeout:160})
     else setTimeout(tile,24)
    }
   }catch{done()}
  }
  tile()
 }
 const [motion,aspect,speed,wall]=['motion','aspect','velocity','wall'].map(n=>gl.getUniformLocation(program,n))
 const control=gl.getUniformLocation(program,'control')
 let dirty=true
 function prepare(w,h,isWall=false){
  if(gl.isContextLost())return false
  if(dirty){
   active=allocate(cards[0].width)
   cards.forEach(upload)
   gl.generateMipmap(target)
   if(gl.getError()!==gl.NO_ERROR)return false
   dirty=false
  }
  const scale=Math.min(screen.dpr,3,Math.min(maxSide,4096)/Math.max(w,h),
    Math.sqrt((screen.economy?2.1e6:8.3e6)/(w*h)))
  if(!upgrade&&!screen.economy&&maxSide>=4096&&Math.max(w,h)*scale>=1700){
   upgrade=true;screen.upgrade()
  }
  if(surface.width!==Math.round(w*scale)||surface.height!==Math.round(h*scale)){
   surface.width=Math.round(w*scale);surface.height=Math.round(h*scale)
   gl.viewport(0,0,surface.width,surface.height)
  }
  // A full-screen, unblended wall overwrites every pixel.
  if(!isWall)gl.clear(gl.COLOR_BUFFER_BIT)
  return true
 }
 function draw(count,isWall){
  gl.uniform1i(wall,isWall?1:0)
  gl.bufferSubData(gl.ARRAY_BUFFER,0,vertices.subarray(0,isWall?40:count*points*10))
  if(isWall)gl.disable(gl.BLEND)
  gl.drawElements(gl.TRIANGLES,isWall?6:count*perCard,gl.UNSIGNED_SHORT,isWall?0:12)
  if(isWall)gl.enable(gl.BLEND)
 }
 return {
  refine,
  wall(w,h,t,f,x,y,v,mode,amount){
   if(!prepare(w,h,true))return false
   for(let i=0;i<4;i++){
    const u=i%2,b=i>>1
    vertices.set([2*u-1,1-2*b,0,1,u,b,0,1,0,0],i*10)
   }
   gl.uniform4f(motion,t,f,x*.45,y*.45)
   gl.uniform1f(aspect,w/h);gl.uniform1f(speed,v);gl.uniform2f(control,mode,amount)
   draw(1,true)
   return true
  },
  cards(planes,w,h,clip,small){
   if(!prepare(w,h))return false
   let at=0
   for(const q of planes){
    const c=Math.cos(q.rot),s=Math.sin(q.rot)
    const bend=q.bend,twist=q.twist
    for(const {u,v,dx,dy,bow,curl,fold,cross} of mesh){
     const lag=q.wave*(fold*(.52+.6*dx)+.36*cross*dy)
     const perspective=1+dx*q.yaw+dy*q.pitch+bend*bow*.16+twist*dx*dy+lag*.24
     const x=(dx*q.ratio+bend*(bow-.55)*(.86+.38*dx)+twist*dy*dy+lag*.43)*q.w
     const y=(dy*1.22*q.height+dx*q.skew+twist*(curl-.5)*.62+dx*dy*bend+q.wave*(cross*.32+dy*curl*.8))*q.w
     let sx=(2*q.x/w-1)*perspective+2*(x*c-y*s)/w
     let sy=(1-2*q.y/h)*perspective-2*(x*s+y*c)/h
     let depth=perspective
     if(q.tiling){
      const U=q.gx+dx*.92,V=q.gy+dy*.93
      const row=-U*.44+V*.93+q.pan
      const d=1-row*.073
      sx+=q.tiling*((2*q.ox/w-1)*d+2*(U*.91+V*.51)*q.unit/w-sx)
      sy+=q.tiling*((1-2*q.oy/h)*d-2*row*q.unit*.79/h-sy)
      depth+=q.tiling*(d-depth)
     }
     vertices[at++]=sx;vertices[at++]=sy
     vertices[at++]=0;vertices[at++]=depth
     vertices[at++]=u;vertices[at++]=v
     vertices[at++]=q.i%16;vertices[at++]=q.alpha
     vertices[at++]=q.fringe+Math.abs(lag)*.075;vertices[at++]=q.yaw*2.3+dy*bend*4-dx*twist*3+lag*3
    }
   }
   if(clip){
    gl.enable(gl.SCISSOR_TEST)
    gl.scissor(0,0,surface.width*(small?1:1-.5*clip),surface.height*(small?1-.57*clip:1))
   }
   draw(planes.length,false)
   gl.disable(gl.SCISSOR_TEST)
   return true
  }
 }
}

// Keep one in-flight frame and one replacement, never a queue of old poses.
async function startRenderer(cards,anchor,images,activate){
 await Promise.allSettled(images.map(img=>img.decode()))
 const create=()=>{
  const canvas=document.createElement('canvas')
  canvas.setAttribute('aria-hidden','true')
  canvas.style.pointerEvents='none'
  canvas.hidden=true
  anchor.after(canvas)
  return canvas
 }
 const local=()=>{
  const canvas=create(),screen={dpr:devicePixelRatio,economy,upgrade:()=>engine.refine(images,names),
    refined(){lastStage=lastWarp=''}}
  const engine=makeRenderer(cards,canvas,screen)
  if(!engine){canvas.remove();activate(null);return}
  addEventListener('pagehide',e=>{
   if(!e.persisted)canvas.getContext('webgl')?.getExtension('WEBGL_lose_context')?.loseContext()
  },{once:true})
  function draw(mode,args){
   screen.dpr=devicePixelRatio
   const ok=engine[mode](...args)
   canvas.hidden=!ok
   return ok
  }
  activate({cards:(...args)=>draw('cards',args),wall:(...args)=>draw('wall',args),hide(){if(!canvas.hidden)canvas.hidden=true}})
 }
 if(!window.Worker||!window.createImageBitmap||!HTMLCanvasElement.prototype.transferControlToOffscreen)return local()
 const canvas=create()
 let worker,busy=false,pending,mode='',failed=false,epoch=0,sentEpoch=0
 function fallback(){
  if(failed)return
  failed=true
  worker?.terminate()
  canvas.remove()
  local()
 }
 function send(kind,args){
  // During a direct seek keep the current surface composited until the
  // next worker frame. Recreating the full-DPI layer can miss a v-sync.
  if(kind!==mode){mode=kind;epoch++}
  if(busy)pending={kind,args}
  else{
   busy=true
   sentEpoch=epoch
   worker.postMessage({kind,args,dpr:devicePixelRatio})
  }
  return true
 }
 try{
  worker=new Worker('gallery-worker.js')
  worker.onerror=fallback
  addEventListener('pagehide',e=>{if(!e.persisted){failed=true;worker.terminate()}})
  worker.onmessage=({data})=>{
   if(failed)return
   if(data==='failed')return fallback()
   if(data==='refined'){lastStage=lastWarp='';return}
   if(data==='upgrade'){
    // Transfer only the centre crop used on the print, never full 2x screens.
    // Yield between decodes so a high-DPI upgrade never starts all four
    // resizes on the first input frame. Keep drawing from the current atlas.
    const shots=[]
    const next=async()=>{
     if(failed){shots.forEach(s=>s.close());return}
     const img=images[shots.length]
     try{
      const h=img.naturalHeight,w=Math.round(h*.91)
      shots.push(await createImageBitmap(img,Math.round((img.naturalWidth-w)/2),0,w,h,
       {resizeWidth:932,resizeHeight:1024,resizeQuality:'high'}))
      if(failed)shots.forEach(s=>s.close())
      else if(shots.length===images.length)worker.postMessage({kind:'hd',shots,labels:names},shots)
      else queueCrop()
     }catch{shots.forEach(s=>s.close())}
    }
    function queueCrop(){
     if(window.requestIdleCallback)requestIdleCallback(next,{timeout:100})
     else setTimeout(next,16)
    }
    if(images.length)queueCrop()
    return
   }
   if(data==='ready'){
    activate({worker:true,get pendingCards(){return canvas.hidden},
     cards:(...args)=>{send('cards',args);return !canvas.hidden},wall:(...args)=>send('wall',args),
     hide(){if(mode){mode='';pending=null;canvas.hidden=true}}})
    return
   }
   if(data===mode&&sentEpoch===epoch)canvas.hidden=false
   busy=false
   if(pending){
    const frame=pending
    pending=null
    send(frame.kind,frame.args)
   }
  }
  const bitmaps=await Promise.all(cards.map(card=>createImageBitmap(card)))
  const surface=canvas.transferControlToOffscreen()
  worker.postMessage({kind:'init',bitmaps,surface,economy,dpr:devicePixelRatio},[surface,...bitmaps])
 }catch{fallback()}
}
