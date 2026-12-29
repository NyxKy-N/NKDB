import {WebGLRenderer,WebGLRenderTarget,Scene,Mesh,ShaderMaterial,PlaneGeometry,
  OrthographicCamera,CanvasTexture,LinearFilter,NoBlending} from 'three'
import profile from './aurora-profile.glsl?raw'
import composite from './aurora-composite.glsl?raw'
import {washTexture} from './device-sync/aurora.js'

const vertexShader='varying vec2 coord;void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}'
const now=()=>performance.now()
const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255)
const notify=(state,extra={})=>postMessage({state,...extra})
const canvas=new OffscreenCanvas(1,1)
let renderer,gl,ext,geometry,target,profileScene,screen,camera,texture,uniforms
let latest,ready=false,retiring=false,epoch=1,query,failed=false,stats={}
function scene(fragmentShader){
  const scene=new Scene()
  const material=new ShaderMaterial({uniforms,fragmentShader,vertexShader,blending:NoBlending,
    depthTest:false,depthWrite:false,precision:'highp'})
  const plane=new Mesh(geometry,material)
  plane.frustumCulled=false
  scene.add(plane)
  return scene
}
function dispose(){
  ready=false
  if(query)gl.deleteQuery(query)
  query=null
  target?.dispose()
  texture?.dispose()
  geometry?.dispose()
  for(const s of [profileScene,screen])s?.children[0].material.dispose()
  renderer?.dispose()
  renderer=null
}
function paint(t,measure=false){
  if(query&&gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE)){
    if(!gl.getParameter(ext.GPU_DISJOINT_EXT))stats.gpuMs=gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6
    gl.deleteQuery(query)
    query=null
  }
  const time=measure&&ext&&!query
  if(time){
    query=gl.createQuery()
    gl.beginQuery(ext.TIME_ELAPSED_EXT,query)
  }
  uniforms.t.value=t
  renderer.setRenderTarget(target)
  renderer.render(profileScene,camera)
  renderer.setRenderTarget(null)
  renderer.render(screen,camera)
  if(time)gl.endQuery(ext.TIME_ELAPSED_EXT)
  if(failed)throw Error('shader')
}
function configure(c){
  for(const key of ['origin','point','start','center','down','pointer'])uniforms[key].value=c[key]
}
function acknowledge(){
  configure(latest)
  notify('READY',{generation:latest.generation,stats})
}
// Shader programs do not depend on the palette, launch position or viewport.
// Compile once on the very same worker, keeping the drawing buffer at 1x1.
// Only a save can request a sized surface, textures or a presented frame.
let programs,building=false
async function compile(stamp){
  const started=now()
  stats={epoch:stamp,canDispose:true}
  failed=false
  gl=canvas.getContext('webgl2',{alpha:true,antialias:false,premultipliedAlpha:true,depth:false,stencil:false})
  if(!gl)throw Error('webgl2')
  renderer=new WebGLRenderer({canvas,context:gl,alpha:true,antialias:false,premultipliedAlpha:true})
  renderer.debug.onShaderError=()=>{if(epoch===stamp)failed=true}
  renderer.autoClear=false
  ext=gl.getExtension('EXT_disjoint_timer_query_webgl2')
  stats.timer=!!ext
  stats.parallel=!!gl.getExtension('KHR_parallel_shader_compile')
  stats.contextMs=now()-started
  target=new WebGLRenderTarget(1,2,{depthBuffer:false,stencilBuffer:false,minFilter:LinearFilter,magFilter:LinearFilter})
  geometry=new PlaneGeometry(2,2)
  camera=new OrthographicCamera(-1,1,1,-1,0,1)
  uniforms={}
  profileScene=scene(profile)
  screen=scene(composite)
  const compiling=now()
  renderer.setRenderTarget(target)
  const first=renderer.compileAsync(profileScene,camera)
  renderer.setRenderTarget(null)
  await Promise.all([first,renderer.compileAsync(screen,camera)])
  if(stamp===epoch)stats.compileMs=now()-compiling
}
async function initialise(stamp){
  const started=now()
  notify('COMPILING')
  await (programs??=compile(stamp))
  if(stamp!==epoch)return
  stats.waitMs=now()-started
  const c=latest
  renderer.setSize(c.width,c.height,false)
  const size=Math.max(4096,Math.ceil(c.halfArc*c.width/c.w))
  if(size>renderer.capabilities.maxTextureSize||gl.drawingBufferWidth!==c.width||gl.drawingBufferHeight!==c.height)
    throw Error('dimensions')
  target.setSize(size,2)
  texture=new CanvasTexture(washTexture(c.dark,c.colors,true,c.purple))
  texture.generateMipmaps=false
  texture.minFilter=LinearFilter
  texture.flipY=false
  texture.premultiplyAlpha=true
  const palette=Array.from({length:8},(_,i)=>rgb(c.colors[i%c.colors.length])).flat()
  Object.assign(uniforms,Object.fromEntries(Object.entries({t:.175,profile:target.texture,wash:texture,palette,
    count:c.colors.length,radius:c.radius,size:[c.w,c.h],depth:c.depth,dark:Number(c.dark),halfArc:c.halfArc,
    aa:.5*c.w/c.width,point:null,start:null,origin:0,center:0,pointer:0,down:0}).map(([k,value])=>[k,{value}])))
  configure(c)
  notify('PREPARING_SURFACES')
  const upload=now()
  renderer.initTexture(texture)
  renderer.initRenderTarget(target)
  stats.uploadSubmitMs=now()-upload
  const draw=now()
  paint(.175,true)
  canvas.transferToImageBitmap().close()
  stats.drawSubmitMs=now()-draw
  // Don't report ready until the real passes have retired on this context.
  const sync=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0)
  gl.flush()
  if(!sync)throw Error('fence')
  try{
    while(epoch===stamp){
      await new Promise(resolve=>setTimeout(resolve,8))
      if(epoch!==stamp)return
      const result=gl.clientWaitSync(sync,0,0)
      if(result===gl.WAIT_FAILED||now()-draw>5000)throw Error('fence')
      if(result!==gl.TIMEOUT_EXPIRED)break
    }
  }finally{if(stamp===epoch)gl.deleteSync(sync)}
  if(stamp!==epoch)return
  Object.assign(stats,{fenceMs:now()-draw,totalMs:now()-started,programs:renderer.info.programs.length,
    textures:renderer.info.memory.textures,geometries:renderer.info.memory.geometries,profileWidth:size})
  ready=true
  acknowledge()
}
function fallback(error){
  if(gl?.isContextLost())return
  const reason=error?.message
  notify('FALLBACK',{reason:['webgl2','dimensions','shader','fence'].includes(reason)?reason:'renderer'})
}
function prepareContext(){
  building=true
  const stamp=epoch
  initialise(stamp).catch(error=>{
    if(epoch===stamp)fallback(error)
  })
}
canvas.addEventListener('webglcontextlost',event=>{
  if(retiring)return
  event.preventDefault()
  epoch++
  ready=false
  if(latest)notify('CONTEXT_LOST')
})
canvas.addEventListener('webglcontextrestored',()=>{
  if(retiring)return
  dispose()
  programs=undefined
  building=false
  if(!latest)return
  notify('RECOVERING')
  prepareContext()
})
self.onmessage=({data})=>{
  if(retiring)return
  if(data.primeContext){
    if(!latest&&!programs){
      const stamp=epoch
      programs=compile(stamp)
      // A speculative failure must not create an unhandled rejection.
      programs.catch(()=>{
        if(stamp===epoch&&!latest){dispose();programs=undefined}
      })
    }
    return
  }
  if(data.dispose){
    if(data.generation!==latest?.generation)return
    retiring=true
    epoch++
    try{
      // Retire Three resources while the GL context still exists. Do not
      // enter the recovery path for an intentional, final context loss.
      dispose()
      canvas.width=canvas.height=1
      gl?.flush()
      gl?.getExtension('WEBGL_lose_context')?.loseContext()
      notify('DISPOSED',{generation:data.generation})
    }finally{self.close()}
    return
  }
  try{
    if(data.config){
      if(latest&&data.config.generation<=latest.generation)return
      latest=data.config
      if(!building)prepareContext()
      else if(ready)acknowledge()
      return
    }
    const {generation,id,t}=data
    if(!ready||generation!==latest.generation)return
    paint(t,id===1||id%24===0)
    const bitmap=canvas.transferToImageBitmap()
    // Transfer failure leaves ownership in this worker.
    try{postMessage({generation,id,t,bitmap,gpuMs:stats.gpuMs},[bitmap])}
    catch(error){bitmap.close();throw error}
  }catch(error){fallback(error)}
}
