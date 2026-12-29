export interface Presentation {
  present():void
  hide():void
  dispose():void
}

// The 2D layer is authoritative for text metrics, theme colors and hit testing.
// WebGL only composites its pixels. It is never required to edit or export.
export function cardPresentation(source:HTMLCanvasElement):Presentation {
  const fallback=()=>{source.hidden=false}
  const plain={present:fallback,hide:()=>{source.hidden=true},dispose:()=>{}}
  try{if(sessionStorage.getItem('nkdb:5:renderer')!=='webgl2')return plain}catch{return plain}
  const layer=document.createElement('canvas')
  const gl=layer.getContext('webgl2',{alpha:true,antialias:false,premultipliedAlpha:true,depth:false})
  if(!gl)return plain
  layer.className=source.className
  layer.setAttribute('aria-hidden','true')
  source.after(layer)
  layer.hidden=true
  let texture:WebGLTexture|null=null,program:WebGLProgram|null=null
  function free(){
    gl!.deleteTexture(texture);gl!.deleteProgram(program)
    texture=program=null
  }
  function init(){
    const g=gl!
    program=g.createProgram()
    if(!program)return
    for(const [type,body] of [
      [g.VERTEX_SHADER,'out vec2 uv;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);uv=vec2(p.x,1.-p.y);gl_Position=vec4(p*2.-1.,0.,1.);}'],
      [g.FRAGMENT_SHADER,'precision highp float;in vec2 uv;uniform sampler2D frame;out vec4 color;void main(){color=texture(frame,uv);}']
    ] as const){
      const shader=g.createShader(type)
      if(!shader)return free()
      g.shaderSource(shader,'#version 300 es\n'+body)
      g.compileShader(shader);g.attachShader(program,shader);g.deleteShader(shader)
    }
    g.linkProgram(program)
    if(!g.getProgramParameter(program,g.LINK_STATUS))return free()
    g.useProgram(program)
    texture=g.createTexture()
    if(!texture)return free()
    g.bindTexture(g.TEXTURE_2D,texture)
    g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.NEAREST)
    g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.NEAREST)
    g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true)
  }
  const lost=(event:Event)=>{
    event.preventDefault()
    if(!layer.hidden)fallback()
    layer.hidden=true
    free()
  }
  layer.addEventListener('webglcontextlost',lost)
  layer.addEventListener('webglcontextrestored',init)
  init()
  return {
    present(){
      if(!texture||gl.isContextLost()){layer.hidden=true;return fallback()}
      try{
        if(layer.width!==source.width)layer.width=source.width
        if(layer.height!==source.height)layer.height=source.height
        layer.style.cssText=source.style.cssText
        gl.viewport(0,0,source.width,source.height)
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source)
        gl.drawArrays(gl.TRIANGLES,0,3)
        if(gl.getError()!==gl.NO_ERROR)throw Error('Frame unavailable')
        layer.hidden=false;source.hidden=true
      }catch{layer.hidden=true;fallback();free()}
    },
    hide(){source.hidden=layer.hidden=true},
    dispose(){
      layer.removeEventListener('webglcontextlost',lost)
      layer.removeEventListener('webglcontextrestored',init)
      free();layer.remove()
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
  }
}
