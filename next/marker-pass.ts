type Marker={x:number,y:number,w:number,h:number,minor:boolean,selected:boolean,locked:boolean}
type Pose={x:number,y:number,k:number}

// Render dense marker layers in one instanced pass. The Canvas compositor
// owns the cached image and remains usable even if the driver loses context.
export function markerPass(lost?:()=>void){
  const target=document.createElement('canvas')
  const gl=target.getContext('webgl2',{alpha:true,antialias:true,failIfMajorPerformanceCaveat:true,powerPreference:'low-power'})
  if(!gl)return null
  if(lost)target.addEventListener('webglcontextlost',lost,{once:true})
  const program=gl.createProgram(),buffer=gl.createBuffer()
  const dispose=()=>{
    if(lost)target.removeEventListener('webglcontextlost',lost)
    gl.deleteBuffer(buffer)
    gl.deleteProgram(program)
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
  if(!program||!buffer){dispose();return null}
  const attach=(kind:number,source:string)=>{
    const s=gl.createShader(kind)
    if(!s)return
    gl.shaderSource(s,source)
    gl.compileShader(s)
    gl.attachShader(program,s)
    gl.deleteShader(s)
  }
  attach(gl.VERTEX_SHADER,`#version 300 es
    layout(location=0) in vec4 rect;
    layout(location=1) in vec2 flags;
    uniform vec3 camera;
    uniform vec2 extent;
    uniform vec3 accent, ink;
    out vec4 paint;
    void main(){
      vec2 uv=vec2(gl_VertexID & 1,gl_VertexID >> 1);
      vec2 pixel=camera.xy+rect.xy*camera.z+uv*max(vec2(2.),rect.zw*camera.z);
      gl_Position=vec4((2.*pixel/extent-1.)*vec2(1.,-1.),0.,1.);
      paint=vec4(mix(accent,ink,flags.x)*flags.y,flags.y);
    }`)
  attach(gl.FRAGMENT_SHADER,`#version 300 es
    precision highp float;
    in vec4 paint;
    out vec4 frag;
    void main(){frag=paint;}`)
  gl.linkProgram(program)
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)){dispose();return null}
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
  for(const i of [0,1]){
    gl.enableVertexAttribArray(i)
    gl.vertexAttribPointer(i,i?2:4,gl.FLOAT,false,24,i*16)
    gl.vertexAttribDivisor(i,1)
  }
  const loc=(name:string)=>gl.getUniformLocation(program,name)
  const camera=loc('camera'),extent=loc('extent'),accent=loc('accent'),ink=loc('ink')
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
  let data=new Float32Array(0)
  const paint=(ctx:CanvasRenderingContext2D,markers:Map<Element,Marker>,a:Pose,d:number,primary:string,text:string)=>{
    if(gl.isContextLost())return false
    const {width,height}=ctx.canvas
    if(target.width!==width)target.width=width
    if(target.height!==height)target.height=height
    if(data.length<markers.size*6){
      data=new Float32Array(2**Math.ceil(Math.log2(markers.size*6)))
      gl.bufferData(gl.ARRAY_BUFFER,data.byteLength,gl.DYNAMIC_DRAW)
    }
    let i=0,start=data.length,end=0
    function write(value:number){
      const f=Math.fround(value)
      if(data[i]!==f){data[i]=f;start=Math.min(start,i);end=i+1}
      i++
    }
    for(const n of markers.values()){
      write(n.x);write(n.y);write(n.w);write(n.h)
      write(+n.selected);write(n.minor?.48:1)
    }
    if(end>start)gl.bufferSubData(gl.ARRAY_BUFFER,start*4,data,start,end-start)
    function color(location:WebGLUniformLocation|null,css:string){
      ctx.fillStyle=css
      const hex=ctx.fillStyle
      if(!/^#[0-9a-f]{6}$/i.test(hex))return false
      const rgb=parseInt(hex.slice(1),16)
      gl!.uniform3f(location,(rgb>>16)/255,((rgb>>8)&255)/255,(rgb&255)/255)
      return true
    }
    if(!color(accent,primary)||!color(ink,text))return false
    gl.viewport(0,0,width,height)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.uniform3f(camera,a.x,a.y,a.k)
    gl.uniform2f(extent,width/d,height/d)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,markers.size)
    if(gl.isContextLost()||gl.getError()!==gl.NO_ERROR)return false
    ctx.save()
    ctx.resetTransform()
    ctx.globalAlpha=1
    try{ctx.drawImage(target,0,0)}finally{ctx.restore()}
    return true
  }
  return {paint,dispose,lost:()=>gl.isContextLost()}
}
