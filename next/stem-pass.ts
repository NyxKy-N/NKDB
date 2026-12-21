// Serialized into the edge worker. Keep this factory free of module captures.
// One uniform stroke group per painter pass. Dashed styles stay on Canvas.
export function stemPass(){
  const target=new OffscreenCanvas(1,1)
  const gl=target.getContext('webgl2',{alpha:true,premultipliedAlpha:true,antialias:false,
    failIfMajorPerformanceCaveat:true,powerPreference:'high-performance'})
  if(!gl)return null
  const buffer=gl.createBuffer(),program=gl.createProgram()
  const dispose=()=>{
    gl.deleteBuffer(buffer)
    gl.deleteProgram(program)
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
  if(!buffer||!program){dispose();return null}
  function attach(type:number,source:string){
    const shader=gl!.createShader(type)
    if(!shader)return
    gl!.shaderSource(shader,source)
    gl!.compileShader(shader)
    gl!.attachShader(program!,shader)
    gl!.deleteShader(shader)
  }
  attach(gl.VERTEX_SHADER,`#version 300 es
    layout(location=0) in vec4 ends;
    uniform vec2 extent;
    uniform float radius;
    out vec2 local;
    flat out float lengthPx;
    void main(){
      vec2 delta=ends.zw-ends.xy;
      lengthPx=length(delta);
      vec2 along=delta/max(lengthPx,0.00001);
      vec2 normal=vec2(-along.y,along.x);
      float pad=radius+1.;
      local=vec2(mix(-pad,lengthPx+pad,float(gl_VertexID&1)),mix(-pad,pad,float(gl_VertexID>>1)));
      vec2 p=ends.xy+along*local.x+normal*local.y;
      gl_Position=vec4((2.*p/extent-1.)*vec2(1.,-1.),0.,1.);
    }`)
  attach(gl.FRAGMENT_SHADER,`#version 300 es
    precision highp float;
    uniform float radius;
    uniform vec4 color;
    in vec2 local;
    flat in float lengthPx;
    out vec4 paint;
    void main(){
      float dist=length(vec2(local.x-clamp(local.x,0.,lengthPx),local.y));
      float coverage=clamp(radius+0.5-dist,0.,min(1.,2.*radius));
      paint=color*coverage;
    }`)
  gl.linkProgram(program)
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)){dispose();return null}
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0,4,gl.FLOAT,false,0,0)
  gl.vertexAttribDivisor(0,1)
  // Canvas strokes all subpaths together. Overlaps must not darken.
  gl.enable(gl.BLEND)
  gl.blendEquation(gl.MAX)
  const extent=gl.getUniformLocation(program,'extent')
  const radius=gl.getUniformLocation(program,'radius')
  const color=gl.getUniformLocation(program,'color')
  let data=new Float32Array(0),lastColor=''
  const swatch=new OffscreenCanvas(1,1).getContext('2d',{willReadFrequently:true})!
  function paint(ctx:OffscreenCanvasRenderingContext2D,lines:Float64Array,visible:Set<number>,
                 x:number,y:number,scale:number,stroke:string,weight:number,group=0){
    if(gl!.isContextLost())throw Error('GPU context lost')
    const {width,height}=ctx.canvas
    if(target.width!==width)target.width=width
    if(target.height!==height)target.height=height
    if(gl!.drawingBufferWidth!==width||gl!.drawingBufferHeight!==height)return false
    if(lastColor!==stroke){
      swatch.clearRect(0,0,1,1)
      swatch.fillStyle=stroke
      swatch.fillRect(0,0,1,1)
      const [r,g,b,a]=swatch.getImageData(0,0,1,1).data
      const k=a/65025
      gl!.uniform4f(color,r*k,g*k,b*k,a/255)
      lastColor=stroke
    }
    const grow=data.length<visible.size*4
    if(grow){
      data=new Float32Array(2**Math.ceil(Math.log2(visible.size*4)))
      gl!.bufferData(gl!.ARRAY_BUFFER,data.byteLength,gl!.DYNAMIC_DRAW)
    }
    let count=0,start=data.length,end=0
    function put(v:number){
      const f=Math.fround(v)
      if(data[count]!==f){data[count]=f;start=Math.min(count,start);end=count+1}
      count++
    }
    for(const i of visible){
      if(lines[i+4]!==group)continue
      const a=lines[i]*scale+x,b=lines[i+1]*scale+y,c=lines[i+2]*scale+x,d=lines[i+3]*scale+y
      if(!(Math.max(Math.abs(a),Math.abs(b),Math.abs(c),Math.abs(d))<1e6)||a===c&&b===d){data=new Float32Array(0);return false}
      put(a);put(b);put(c);put(d)
    }
    if(!count)return false
    if(end>start)gl!.bufferSubData(gl!.ARRAY_BUFFER,start*4,data,start,end-start)
    gl!.viewport(0,0,width,height)
    gl!.uniform2f(extent,width,height)
    gl!.uniform1f(radius,weight*scale/2)
    gl!.clear(gl!.COLOR_BUFFER_BIT)
    gl!.drawArraysInstanced(gl!.TRIANGLE_STRIP,0,4,count/4)
    if(gl!.isContextLost()||gl!.getError()!==gl!.NO_ERROR)throw Error('GPU stroke pass failed')
    ctx.save()
    try{ctx.resetTransform();ctx.globalAlpha=1;ctx.drawImage(target,0,0)}
    finally{ctx.restore()}
    return true
  }
  return {paint,dispose}
}
