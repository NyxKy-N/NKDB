import {outline} from './er-motion'

export type Paint={bg:string,line:string,lw:number,r:number,font:string,ink:string}
type Card={x:number,y:number,w:number,h:number,rel:boolean,label:string}
export type Item={card:Card,style:Paint,weak:boolean}
export function paintCard(c:CanvasRenderingContext2D,b:Card,p:Paint,weak:boolean,fast:boolean,previousFont?:string){
  const {x,y,w,h,rel,label}=b
  c.fillStyle=p.bg;c.strokeStyle=p.line;c.lineWidth=p.lw
  outline(c,b,p.lw/2,p.r)
  c.fill();c.stroke()
  if(weak){
    c.beginPath()
    c.roundRect(x+4,y+4,w-8,h-8,Math.max(0,p.r-4))
    c.lineWidth=1.4;c.stroke()
  }
  c.fillStyle=p.ink
  if(previousFont!==p.font)c.font=p.font
  if(fast)c.fillText(label,x+w/2,y+h/2,w-(rel?20:12))
  else c.fillText(label,x+w/2,y+h/2)
}

// Rasterize glyphs with the same browser font engine as the compatibility path.
// One bounded texture, updated only for changed card sprites, one instanced draw.
export function nodePass(){
  return spritePass<Item>(item=>{
    const {card:{w,h,label,rel},weak,style}=item
    return JSON.stringify([w,h,label,rel,weak,style])
  },(brush,item)=>paintCard(brush,{...item.card,x:0,y:0},item.style,item.weak,false))
}

type Bounds={x:number,y:number,w:number,h:number}
export function spritePass<T extends {card:Bounds}>(identity:(item:T)=>string,
  paint:(brush:CanvasRenderingContext2D,item:T)=>void, atlas=2048){
  const target=document.createElement('canvas'),source=document.createElement('canvas')
  const brush=source.getContext('2d')
  if(!brush)return null
  const gl=target.getContext('webgl2',{alpha:true,preserveDrawingBuffer:true,premultipliedAlpha:true,antialias:false,failIfMajorPerformanceCaveat:true})
  if(!gl)return null
  const program=gl.createProgram(),buffer=gl.createBuffer(),texture=gl.createTexture()
  const cache=new Map<string,{x:number,y:number}>()
  function dispose(){
    cache.clear()
    gl!.deleteTexture(texture);gl!.deleteBuffer(buffer);gl!.deleteProgram(program)
    gl!.getExtension('WEBGL_lose_context')?.loseContext()
    target.width=target.height=source.width=source.height=0
  }
  if(!program||!buffer||!texture){dispose();return null}
  function attach(type:number,text:string){
    const sh=gl!.createShader(type)
    if(!sh)return
    gl!.shaderSource(sh,text);gl!.compileShader(sh);gl!.attachShader(program!,sh);gl!.deleteShader(sh)
  }
  attach(gl.VERTEX_SHADER,`#version 300 es
    layout(location=0) in vec4 rect;
    layout(location=1) in vec2 origin;
    uniform vec2 screenSize;
    out vec2 uv;
    void main(){
      vec2 corner=vec2(gl_VertexID&1,gl_VertexID>>1);
      vec2 pos=rect.xy+corner*rect.zw;
      gl_Position=vec4(pos/screenSize*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
      uv=(origin+corner*rect.zw)/${atlas}.;
    }`)
  attach(gl.FRAGMENT_SHADER,`#version 300 es
    precision highp float;
    uniform sampler2D atlas;
    in vec2 uv;
    out vec4 result;
    void main(){result=texture(atlas,uv);}`)
  gl.linkProgram(program)
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)){dispose();return null}
  gl.useProgram(program)
  gl.bindTexture(gl.TEXTURE_2D,texture)
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,atlas,atlas,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,1)
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
  for(const i of [0,1]){
    gl.enableVertexAttribArray(i)
    gl.vertexAttribPointer(i,i?2:4,gl.FLOAT,false,24,i*16)
    gl.vertexAttribDivisor(i,1)
  }
  gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
  const extent=gl.getUniformLocation(program,'screenSize')
  let left=0,top=0,row=0,scale=0
  let previous:Float32Array|undefined
  function reset(){previous=undefined;cache.clear();left=top=row=0}
  return {dispose,reset,draw(c:CanvasRenderingContext2D,items:T[],zoom:number,x:number,y:number){
    if(gl.isContextLost())throw Error('node context lost')
    if(scale!==zoom){reset();scale=zoom}
    const data=new Float32Array(items.length*6)
    let offset=0
    for(const item of items){
      const {card}=item
      const {w,h}=card
      const key=identity(item)
      const width=Math.ceil(w*zoom)+4,height=Math.ceil(h*zoom)+4
      let tile=cache.get(key)
      if(!tile){
        if(left+width>atlas){top+=row;row=left=0}
        if(width>atlas||top+height>atlas){reset();return false}
        source.width=width;source.height=height
        brush.textAlign='center';brush.textBaseline='middle'
        brush.setTransform(zoom,0,0,zoom,2,2)
        paint(brush,item)
        gl.texSubImage2D(gl.TEXTURE_2D,0,left,top,gl.RGBA,gl.UNSIGNED_BYTE,source)
        tile={x:left,y:top}
        cache.set(key,tile)
        row=Math.max(row,height);left+=width
      }
      data.set([x+zoom*card.x-2,y+zoom*card.y-2,width,height,tile.x,tile.y],offset)
      offset+=6
    }
    const {width,height}=c.canvas
    if(target.width!==width||target.height!==height){
      target.width=width;target.height=height
      previous=undefined
    }
    // A changed instance may cover an old neighbour. Clear both footprints,
    // replay the ordered batch through a scissor, and retain all other pixels.
    let x0=width,y0=height,x1=0,y1=0,changed=false
    function include(a:Float32Array,i:number){
      if(i>=a.length)return
      changed=true
      x0=Math.min(x0,Math.floor(a[i])-1)
      y0=Math.min(y0,Math.floor(a[i+1])-1)
      x1=Math.max(x1,Math.ceil(a[i]+a[i+2])+1)
      y1=Math.max(y1,Math.ceil(a[i+1]+a[i+3])+1)
    }
    if(previous){
      for(let i=0;i<Math.max(previous.length,data.length);i+=6){
        for(let j=i;j<i+6;j++)if(previous[j]!==data[j]){
          include(previous,i);include(data,i);break
        }
      }
    }
    if(!previous||changed){
      gl.viewport(0,0,width,height)
      if(previous&&(x1-x0)*(y1-y0)<width*height*.4){
        gl.enable(gl.SCISSOR_TEST)
        gl.scissor(x0,height-y1,x1-x0,y1-y0)
      }
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.uniform2f(extent,width,height)
      gl.bufferData(gl.ARRAY_BUFFER,data,gl.STREAM_DRAW)
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,items.length)
      gl.disable(gl.SCISSOR_TEST)
      previous=data
    }
    if(gl.isContextLost()||gl.getError()!==gl.NO_ERROR)throw Error('node pass unavailable')
    c.save()
    try{c.resetTransform();c.drawImage(target,0,0)}finally{c.restore()}
    return true
  }}
}
