import {captionAnchor} from './dimensions'
type Field={id:string,name:string,labelX?:number,labelY?:number,multi?:boolean,nocard?:boolean,min?:number,max?:string,derived?:unknown,key?:boolean,partial?:boolean,children?:Field[]}
import type {Entity,Relation,SemanticConstraint} from './er-types'
type Note={name:string,x:number,y:number,target:string,parentId?:string,resolved?:boolean}
type Geo=Record<string,{x:number,y:number,w:number,h:number}>
type Drawing={svg:string,width:number,height:number}
type Label={x:number,y:number,text:string,total?:boolean,role?:string,isa?:boolean,constraint?:boolean}
type Tag='path'|'line'|'circle'|'polygon'
class Primitive {
  readonly attrs=new Map<string,string>()
  readonly dataset:Record<string,string>={}
  constructor(readonly tag:Tag){}
  setAttribute(name:string,value:string|number){this.attrs.set(name,String(value))}
  bounds(include:(x:number,y:number,u:number,v:number)=>void){
    const num=(key:string)=>Number(this.attrs.get(key))
    if(this.tag==='circle'){
      const x=num('cx'),y=num('cy'),r=num('r')
      include(x-r,y-r,x+r,y+r)
    }else if(this.tag==='line'){
      const x=num('x1'),y=num('y1'),u=num('x2'),v=num('y2')
      include(Math.min(x,u),Math.min(y,v),Math.max(x,u),Math.max(y,v))
    }else{
      // All emitted path commands are absolute M, L, Q or C. Control points
      // enclose each segment even when its label has been dragged elsewhere.
      const d=this.attrs.get(this.tag==='polygon'?'points':'d')||''
      const nums=d.match(/[-+]?(?:[0-9]+[.]?[0-9]*|[.][0-9]+)(?:e[-+]?[0-9]+)?/gi)||[]
      for(let i=1;i<nums.length;i+=2){
        const x=Number(nums[i-1]),y=Number(nums[i])
        if(Number.isFinite(x)&&Number.isFinite(y))include(x,y,x,y)
      }
    }
  }
  serialize(esc:(v:string)=>string){
    let out='<'+this.tag
    for(const [key,value] of this.attrs)if(/^(?:[xy][12]|c[xy]|r|class|fill|stroke|stroke-width|stroke-linecap|stroke-dasharray|points|d)$/.test(key))
      out+=' '+key+'="'+esc(value)+'"'
    return out+'/>'
  }
}
function recording(){
  const children:Primitive[]=[],labels:Label[]=[]
  return {labels,children,childNodes:children,get childElementCount(){return children.length},
    appendChild:(shape:unknown)=>{
      if(!(shape instanceof Primitive))throw Error('Invalid vector primitive')
      children.push(shape)
    },
    createElementNS:(_:string,tag:Tag)=>new Primitive(tag),
    serialize:(esc:(v:string)=>string)=>children.map(shape=>shape.serialize(esc)).join('')}
}
type ExportContext={
  state:{model:{entities:Entity[],relationships:Relation[],constraints?:SemanticConstraint[],annotations?:Note[]}},
  board:{config:{transparent:boolean}},trace:(geo:Geo,pos:Geo,target:ReturnType<typeof recording>)=>void,
  computeGeo:()=>Geo,layoutAttrs:(geo:Geo)=>Record<string,{labelWidth:number,direction?:string,w:number,h:number,x:number,y:number,comp?:boolean,model:Field}>,
  ownerKeyStats:(kind:string,id:string)=>{total:number},externalIdRelIds:(owner:Entity)=>unknown[],
  esc:(value:string)=>string,clipLabel:(value:string,max:number)=>string,
  allNodes:()=>{node:{id:string,x?:number,y?:number}}[]
}
function build({state,board,trace,computeGeo,layoutAttrs,ownerKeyStats,externalIdRelIds,esc,clipLabel,allNodes}:ExportContext):Drawing{

  const geo = computeGeo();
  const pos = layoutAttrs(geo);
  const scene=recording()
  trace(geo,pos,scene)
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const expand = function (x1:number,y1:number,x2:number,y2:number) {
    minX = Math.min(minX, x1); minY = Math.min(minY, y1);
    maxX = Math.max(maxX, x2); maxY = Math.max(maxY, y2);
  };
  for(const primitive of scene.children)primitive.bounds(expand)
  state.model.entities.forEach(function (ent) {
    const g = geo[ent.id];
    if (g) expand(ent.x, ent.y, ent.x + g.w, ent.y + g.h);
  });
  state.model.relationships.forEach(function (rel) {
    const g = geo[rel.id];
    if (g) expand(rel.x, rel.y, rel.x + g.w, rel.y + g.h);
  });
  Object.keys(pos).forEach(function (aid) {
    const p = pos[aid];
    const pad = Math.max(84, (p.labelWidth||0) + 62);
    const dx=p.model.labelX||0,dy=p.model.labelY||0
    expand(p.x+Math.min(0,dx)-pad,p.y+Math.min(0,dy)-38,p.x+Math.max(0,dx)+pad,p.y+Math.max(0,dy)+38)
  });
  scene.labels.forEach(({x:lx,y:ly,text:txt,role=''})=>{
    if (isFinite(lx) && isFinite(ly)) {const pad=Math.max(36,role.length*7,txt.length*5);expand(lx-pad,ly-24,lx+pad,ly+24)}
  });
  const targets=new Map(allNodes().map(({node})=>[node.id,node]))
  for(const note of state.model.annotations||[]){
    if(note.resolved||note.parentId)continue
    const n=targets.get(note.target),x=(n?.x||0)+note.x,y=(n?.y||0)+note.y
    expand(x,y-16,x+12*note.name.length,y+4)
  }
  if (!isFinite(minX)) { minX = 0; minY = 0; maxX = 480; maxY = 300; }
  const pad = 48;
  const vx = Math.round(minX - pad), vy = Math.round(minY - pad);
  const vw = Math.max(320, Math.round(maxX - minX + pad * 2));
  const vh = Math.max(200, Math.round(maxY - minY + pad * 2));
  const parts:string[] = [];
  parts.push('<svg xmlns="http://www.w3.org/2000/svg" width="' + vw + '" height="' + vh + '" viewBox="' + vx + ' ' + vy + ' ' + vw + ' ' + vh + '">');
  parts.push('<style>' +
    'text{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"PingFang SC","Microsoft YaHei",sans-serif;fill:#1a1c22;}' +
    '.mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;}' +
    '.e-line{stroke:#9aa8c9;stroke-width:1.6;fill:none;}' +
    '.e-line.thick,.e-line.isa{stroke:#2b2720;stroke-width:1.9;fill:none;stroke-linecap:round;stroke-linejoin:round;}' +
    '.e-line.total{stroke:#3c4356;stroke-width:1.45;}' +
    '.e-line.constraint{stroke:#6b7280;stroke-width:1.4;stroke-dasharray:5 4;fill:none;}' +
    '.e-line.attr{stroke:#8697bd;stroke-width:1.7;}' +
    '.e-line.attr.child{stroke-dasharray:5 4;stroke:#93a3c4;stroke-width:1.6;}' +
    '.e-line.keychain{stroke:#17140f;stroke-width:1.9;stroke-linecap:round;fill:none;}' +
    '.e-keydot,.e-keycross{fill:#17140f;}' +
    '.e-isa-tri{fill:#ffffff;stroke:#2b2720;stroke-width:1.9;stroke-linejoin:round;}' +
    '.ent-box{fill:#ffffff;stroke:#3c4356;stroke-width:2;}' +
    '.ent-weak{fill:none;stroke:#3c4356;stroke-width:1.4;}' +
    '.rel-dia{fill:#ffffff;stroke:#3c4356;stroke-width:2;stroke-linejoin:round;}' +
    '.rel-dia-inner{fill:none;stroke:#3c4356;stroke-width:1.4;stroke-linejoin:round;}' +
    '.attr-ball{fill:#ffffff;stroke:#3c4356;stroke-width:1.7;}' +
    '.attr-ball.key{fill:#1a1c22;stroke:#1a1c22;}' +
    '.attr-ball.partial{fill:#ffffff;stroke:#1a1c22;stroke-width:2;stroke-dasharray:3.5 2.5;}' +
    '.attr-ball.derived{stroke-dasharray:3.5 2.5;}' +
    '.attr-ball.child{stroke-dasharray:3 2;stroke-width:1.4;}' +
    '.attr-txt{font-size:11px;font-weight:500;}' +
    '.attr-txt.key{font-weight:700;text-decoration:underline;}' +
    '.attr-txt.partial{font-weight:700;}' +
    '.attr-partial-ul{stroke:#1a1c22;stroke-width:1.1;stroke-dasharray:3 2;}' +
    '.ak-box{fill:#eef2ff;stroke:#6366f1;stroke-width:0.9;}' +
    '.ak-txt{font-size:8.5px;font-weight:700;fill:#4338ca;}' +
    '.attr-card{font-size:9.5px;fill:#6b7280;}' +
    '.card-box{fill:#ffffff;stroke:#cdd6ea;stroke-width:1;}' +
    '.card-box.total{fill:#1a1c22;stroke:#1a1c22;}' +
    '.card-txt{font-size:10.5px;font-weight:600;fill:#3c4356;}' +
    '.card-txt.total{fill:#ffffff;}' +
    '.role-txt{font-size:9.5px;fill:#6b7280;}' +
    '.isa-box{fill:#fbfcff;stroke:#d6deee;stroke-width:1;}' +
    '.isa-txt{font-size:10.5px;font-weight:700;fill:#3c4356;}' +
    '.con-box{fill:#fbfcff;stroke:#6b7280;stroke-width:1.1;stroke-dasharray:4 2.5;}' +
    '.con-txt{font-size:9.5px;font-weight:700;fill:#3c4356;}' +
    '</style>');
  if(!board.config.transparent)parts.push('<rect x="' + vx + '" y="' + vy + '" width="' + vw + '" height="' + vh + '" fill="#fafafc"/>');
  parts.push('<g>' + scene.serialize(esc) + '</g>');
  state.model.entities.forEach(function (ent) {
    const g = geo[ent.id];
    if (!g) return;
    const w = g.w, h = g.h, x = ent.x, y = ent.y;
    parts.push('<g>');
    parts.push('<rect class="ent-box" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="10" ry="10"/>');
    if (ent.weak) {
      parts.push('<rect class="ent-weak" x="' + (x + 4) + '" y="' + (y + 4) + '" width="' + Math.max(8, w - 8) + '" height="' + Math.max(8, h - 8) + '" rx="7" ry="7"/>');
    }
    parts.push('<text x="' + (x + w / 2) + '" y="' + (y + h / 2 + 5) + '" text-anchor="middle" font-size="13.5" font-weight="700">' + esc(clipLabel(ent.name, 14)) + '</text>');
    parts.push('</g>');
  });
  const identifyingRels=new Set<string>()
  const weakEntIds=new Set<string>()
  for(const e of state.model.entities)if(e.weak)weakEntIds.add(e.id)
  const explicitWeak=new Set<string>()
  for(const r of state.model.relationships){
    if(r.identifying===true){
      identifyingRels.add(r.id)
      for(const p of r.participants||[])if(weakEntIds.has(p.entityId))explicitWeak.add(p.entityId)
    }
  }
  for(const wid of weakEntIds){
    if(explicitWeak.has(wid))continue
    let best:string|null=null
    for(const r of state.model.relationships){
      if(r.identifying===false)continue
      const parts=r.participants||[]
      const mine=parts.find(p=>p.entityId===wid)
      if(!mine||mine.max!=='1')continue
      const others=parts.filter(p=>p.entityId!==wid)
      if(others.length!==1)continue
      if(mine.min>=1){best=r.id;break}
      if(!best)best=r.id
    }
    if(best)identifyingRels.add(best)
  }
  state.model.relationships.forEach(function (rel) {
    const g = geo[rel.id];
    if (!g) return;
    const w = g.w, h = g.h, x = rel.x, y = rel.y;
    const pts = [
      (x + w / 2) + ',' + (y + 6),
      (x + w * 154 / 160) + ',' + (y + h / 2),
      (x + w / 2) + ',' + (y + h - 6),
      (x + w * 6 / 160) + ',' + (y + h / 2)
    ].join(' ');
    parts.push('<g>');
    parts.push('<polygon class="rel-dia" points="' + pts + '"/>');
    if (identifyingRels.has(rel.id)) {
      const rx = w * 74 / 160, ry = h / 2 - 6;
      const edge = Math.hypot(rx, ry) || 1;
      const k = Math.max(0.52, 1 - 4.6 * edge / (rx * ry));
      const cx = x + w / 2, cy = y + h / 2, irx = rx * k, iry = ry * k;
      const innerPts = [
        cx.toFixed(1) + ',' + (cy - iry).toFixed(1),
        (cx + irx).toFixed(1) + ',' + cy.toFixed(1),
        cx.toFixed(1) + ',' + (cy + iry).toFixed(1),
        (cx - irx).toFixed(1) + ',' + cy.toFixed(1)
      ].join(' ');
      parts.push('<polygon class="rel-dia-inner" points="' + innerPts + '"/>');
    }
    parts.push('<text x="' + (x + w / 2) + '" y="' + (y + h / 2 + 4) + '" text-anchor="middle" font-size="12.5" font-weight="600">' + esc(clipLabel(rel.name, 14)) + '</text>');
    parts.push('</g>');
  });
  function drawSvgAttr(a:Field,ownerKind:string,rootKind:string,rootId:string,ownerEnt:Entity|null,akIds:Set<string>) {
    const p = pos[a.id];
    if (!p) return;
    const isWeak = !!(ownerEnt && ownerEnt.weak);
    const isPartial = isWeak && !!(a.key || a.partial);
    const extCount = (rootKind === 'entity' && ownerEnt) ? externalIdRelIds(ownerEnt).length : 0;
    const keyCount = ownerKeyStats(rootKind, rootId).total + extCount;
    const singleKey = !isPartial && !!a.key && keyCount === 1;
    const whiteKey = !isPartial && !!a.key && keyCount > 1;
    const r = ownerKind === 'attr' ? 6 : 9;
    const cls = ['attr-ball'];
    if (isPartial) cls.push('partial');
    else if (singleKey) cls.push('key');
    if (a.derived) cls.push('derived');
    if (ownerKind === 'attr') cls.push('child');
    const dashAttr = (a.derived || isPartial) ? ' stroke-dasharray="3.5 2.5"' : '';
    parts.push('<g>');
    if (p.comp) {
      parts.push('<rect class="' + cls.join(' ') + '"' + dashAttr + ' x="' + (p.x - 17) + '" y="' + (p.y - 9) + '" width="34" height="18" rx="9" ry="9"/>');
    } else {
      parts.push('<circle class="' + cls.join(' ') + '"' + dashAttr + ' cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + r + '"/>');
      if (a.multi) {
        parts.push('<circle fill="none" stroke="' + (singleKey ? '#ffffff' : '#3c4356') + '" stroke-width="1.2" cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + Math.max(3, r - 3) + '"/>');
      }
    }
    const dir = p.direction || 'up';
    const width=p.comp?34:2*r,height=2*r
    const txtCls = 'attr-txt' + (isPartial ? ' partial' : a.key ? ' key' : '');
    const at=captionAnchor(dir,width,height,false,13,2)
    const tx=p.x+at.x+(a.labelX||0), ty=p.y+at.y+(a.labelY||0)
    const displayLabel=(a.derived?'ƒ ':'')+a.name
    parts.push('<text class="' + txtCls + '" x="' + tx.toFixed(1) + '" y="' + (ty+4).toFixed(1) + '" text-anchor="' + at.align + '"' +
      (whiteKey ? ' font-weight="700"' : '') + '>' + esc(displayLabel) + '</text>');
    if (isPartial) {
      let approxW = 0;
      for (const ch of displayLabel) approxW += /[一-鿿]/.test(ch) ? 11 : 6.4;
      const ulW = Math.max(12, approxW);
      const x1 = at.align === 'start' ? tx : at.align === 'end' ? tx - ulW : tx - ulW / 2;
      const uy = ty + 6.5;
      parts.push('<line class="attr-partial-ul" x1="' + x1.toFixed(1) + '" y1="' + uy.toFixed(1) + '" x2="' + (x1 + ulW).toFixed(1) + '" y2="' + uy.toFixed(1) + '"/>');
    }
    if (akIds.has(a.id)) {
      const akW = 20, akH = 13;
      const side = dir === 'left' || dir === 'right';
      const ax = side ? p.x - akW / 2 : p.x + width / 2 + 4;
      const ay = side ? p.y - height / 2 - akH - 3 : p.y - akH / 2;
      parts.push('<rect class="ak-box" x="' + ax.toFixed(1) + '" y="' + ay.toFixed(1) + '" width="' + akW + '" height="' + akH + '" rx="3" ry="3"/>' +
        '<text class="ak-txt mono" x="' + (ax + akW / 2).toFixed(1) + '" y="' + (ay + 9.5).toFixed(1) + '" text-anchor="middle">AK</text>');
    }
    if(!a.nocard){
      const card='('+(a.max!==undefined?String(a.min||0)+','+a.max:a.multi?String(a.min||0)+',N':'0,1')+')'
      const badge=captionAnchor(dir,width,height,true,15.5,2)
      parts.push('<text class="attr-card" x="'+p.x+'" y="'+(p.y+badge.y+3)+'" text-anchor="middle">'+esc(card)+'</text>')
    }
    parts.push('</g>');
    for(const child of a.children||[])drawSvgAttr(child,'attr',rootKind,rootId,ownerEnt,akIds)
  }
  state.model.entities.forEach(function (ent) {
    const akIds = new Set<string>();
    for (const ck of ent.candidateKeys || []) for (const mid of ck.members || []) akIds.add(mid);
    ent.attributes.forEach(function (a) {
      drawSvgAttr(a, 'entity', 'entity', ent.id, ent, akIds);
    });
  });
  const noAk = new Set<string>();
  state.model.relationships.forEach(function (rel) {
    rel.attributes.forEach(function (a) {
      drawSvgAttr(a, 'rel', 'relationship', rel.id, null, noAk);
    });
  });
  scene.labels.forEach(({x:lx,y:ly,text:txt,role='',isa,constraint,total:isTotal})=>{
    if (!isFinite(lx) || !isFinite(ly)) return;
    if (constraint) {
      const bw = Math.max(32, txt.length * 7 + 12);
      parts.push('<g><rect class="con-box" x="' + (lx - bw / 2) + '" y="' + (ly - 9) + '" width="' + bw + '" height="18" rx="6" ry="6"/>' +
        '<text class="con-txt mono" x="' + lx + '" y="' + (ly + 3.5) + '" text-anchor="middle">' + esc(txt) + '</text>' +
        (role ? '<text class="role-txt" x="' + lx + '" y="' + (ly + 19) + '" text-anchor="middle">' + esc(role) + '</text>' : '') +
        '</g>');
      return;
    }
    if (isa) {
      const bw = Math.max(38, txt.length * 7.5 + 12);
      parts.push('<g><rect class="isa-box" x="' + (lx - bw / 2) + '" y="' + (ly - 10) + '" width="' + bw + '" height="20" rx="6" ry="6"/>' +
        '<text class="isa-txt mono" x="' + lx + '" y="' + (ly + 3.5) + '" text-anchor="middle">' + esc(txt) + '</text></g>');
      return;
    }
    const bw = Math.max(34, txt.length * 7 + 10);
    parts.push('<g><rect class="card-box' + (isTotal ? ' total' : '') + '" x="' + (lx - bw / 2) + '" y="' + (ly - 9) + '" width="' + bw + '" height="18" rx="5" ry="5"/>' +
      '<text class="card-txt mono' + (isTotal ? ' total' : '') + '" x="' + lx + '" y="' + (ly + 3.5) + '" text-anchor="middle">' + esc(txt) + '</text>' +
      (role ? '<text class="role-txt" x="' + lx + '" y="' + (ly + 19) + '" text-anchor="middle">' + esc(role) + '</text>' : '') +
      '</g>');
  });
  for(const note of state.model.annotations||[]){
    if(note.resolved||note.parentId)continue;
    const n=targets.get(note.target);
    const x=(n?.x||0)+note.x,y=(n?.y||0)+note.y;
    parts.push('<text x="'+x+'" y="'+y+'" font-size="12">'+esc(note.name)+'</text>');
  }
  parts.push('</svg>');
  return { svg: parts.join('\n'), width: vw, height: vh };
}
type IO={download:(filename:string,content:string,mime:string,feedback?:boolean)=>void}
type UI={toast:(msg:string,kind:string)=>void}
type Picker=(options:{suggestedName:string,types:{description:string,accept:Record<string,string[]>}[]})=>Promise<FileSystemFileHandle>
function json(io:IO,name:string,model:unknown){
  io.download(name+'.json',JSON.stringify(model,null,2),'application/json',true)
}
async function png(out:Drawing,filename:string,config:{hd:boolean,transparent:boolean}){
  const picker=(window as Window&{showSaveFilePicker?:Picker}).showSaveFilePicker
  let handle:FileSystemFileHandle|undefined
  if(picker){
    try{
      handle=await picker.call(window,{suggestedName:filename,types:[{description:'PNG image',accept:{'image/png':['.png']}}]})
    }catch(error){if(error instanceof DOMException&&error.name==='AbortError')return false}
  }
  const url=URL.createObjectURL(new Blob([out.svg],{type:'image/svg+xml;charset=utf-8'}))
  const canvas=document.createElement('canvas')
  try{
    const img=new Image()
    img.src=url
    await img.decode()
    const scale=Math.min(config.hd?4:2,8192/Math.max(out.width,out.height))
    canvas.width=Math.max(1,Math.round(out.width*scale))
    canvas.height=Math.max(1,Math.round(out.height*scale))
    const ctx=canvas.getContext('2d')
    if(!ctx)throw Error('Canvas unavailable')
    if(!config.transparent){ctx.fillStyle='#fafafc';ctx.fillRect(0,0,canvas.width,canvas.height)}
    ctx.scale(scale,scale)
    ctx.drawImage(img,0,0)
    const blob=await new Promise<Blob>((ok,fail)=>canvas.toBlob(b=>b?ok(b):fail(Error('PNG encoding failed')),'image/png'))
    if(handle){
      const stream=await handle.createWritable()
      try{await stream.write(blob);await stream.close()}
      catch(error){await stream.abort().catch(()=>{});throw error}
    }else{
      const a=document.createElement('a')
      a.href=URL.createObjectURL(blob)
      a.download=filename
      document.body.append(a)
      try{a.click()}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
    }
    return true
  }finally{URL.revokeObjectURL(url);canvas.width=canvas.height=0}
}
async function image(kind:'svg'|'png',name:string,empty:boolean,draw:()=>Drawing,io:IO,ui:UI,config:{hd:boolean,transparent:boolean}){
  if(empty)return ui.toast('模型还是空的','warn')
  try{
    const out=draw(),file=name+'.'+kind
    if(kind==='svg')return io.download(file,out.svg,'image/svg+xml',true)
    if(!await png(out,file,{hd:config.hd,transparent:config.transparent}))return
    ui.toast('已导出 '+kind.toUpperCase(),'ok')
  }catch{ui.toast('导出 '+kind.toUpperCase()+' 失败','err')}
}
const nkExport={build,json,image}
export type { nkExport }
Object.assign(window,{nkExport})
export {}
