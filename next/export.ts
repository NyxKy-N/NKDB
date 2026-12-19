type Field={id:string,name:string,labelX?:number,labelY?:number,multi?:boolean,nocard?:boolean,min?:number,key?:boolean,children?:Field[]}
type Entity={id:string,name:string,weak?:boolean,x:number,y:number,attributes:Field[]}
type Note={name:string,x:number,y:number,target:string,parentId?:string,resolved?:boolean}
type Geo=Record<string,{x:number,y:number,w:number,h:number}>
type Drawing={svg:string,width:number,height:number}
type Label={x:number,y:number,text:string,total?:boolean,role?:string,isa?:boolean}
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
    if(this.attrs.get('class')==='e-keyhit')return ''
    let out='<'+this.tag
    for(const [key,value] of this.attrs)if(/^(?:[xy][12]|c[xy]|r|class|fill|stroke|stroke-width|stroke-linecap|points|d)$/.test(key))
      out+=' '+key+'="'+esc(value)+'"'
    return out+'/>'
  }
}
function recording(){
  const children:Primitive[]=[],labels:Label[]=[]
  return {labels,children,childNodes:children,get childElementCount(){return children.length},
    appendChild:(shape:Primitive)=>children.push(shape),
    createElementNS:(_:string,tag:Tag)=>new Primitive(tag),
    serialize:(esc:(v:string)=>string)=>children.map(shape=>shape.serialize(esc)).join('')}
}
type ExportContext={
  state:{model:{entities:Entity[],relationships:Entity[],annotations?:Note[]}},
  board:{config:{transparent:boolean}},trace:(geo:Geo,pos:unknown,target:ReturnType<typeof recording>)=>void,
  computeGeo:()=>Geo,layoutAttrs:(geo:Geo)=>Record<string,{labelWidth:number,direction:string,x:number,y:number,comp?:boolean,model:Field}>,
  ownerKeyStats:(kind:string,id:string)=>{total:number},externalIdRelIds:(owner:Entity)=>string[],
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
  scene.labels.forEach(({x:lx,y:ly,text:txt,role='',isa,total:isTotal})=>{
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
    '.e-line.total{stroke:#3c4356;stroke-width:1.6;}' +
    '.e-line.attr{stroke:#8697bd;stroke-width:1.7;}' +
    '.e-line.attr.child{stroke-dasharray:5 4;stroke:#93a3c4;stroke-width:1.6;}' +
    '.e-line.keychain{stroke:#17140f;stroke-width:1.9;stroke-linecap:round;fill:none;}' +
    '.e-keydot,.e-keycross{fill:#17140f;}' +
    '.e-keyhit{fill:none;stroke:none;}' +
    '.e-isa-tri{fill:#ffffff;stroke:#2b2720;stroke-width:1.9;stroke-linejoin:round;}' +
    '.ent-box{fill:#ffffff;stroke:#3c4356;stroke-width:2;}' +
    '.ent-weak{fill:none;stroke:#3c4356;stroke-width:1.4;}' +
    '.rel-dia{fill:#ffffff;stroke:#3c4356;stroke-width:2;stroke-linejoin:round;}' +
    '.attr-ball{fill:#ffffff;stroke:#3c4356;stroke-width:1.7;}' +
    '.attr-ball.key{fill:#1a1c22;stroke:#1a1c22;}' +
    '.attr-ball.child{stroke-dasharray:3 2;stroke-width:1.4;}' +
    '.attr-txt{font-size:11px;font-weight:500;}' +
    '.attr-txt.key{font-weight:700;text-decoration:underline;}' +
    '.attr-card{font-size:9.5px;fill:#6b7280;}' +
    '.card-box{fill:#ffffff;stroke:#cdd6ea;stroke-width:1;}' +
    '.card-box.total{fill:#1a1c22;stroke:#1a1c22;}' +
    '.card-txt{font-size:10.5px;font-weight:600;fill:#3c4356;}' +
    '.card-txt.total{fill:#ffffff;}' +
    '.role-txt{font-size:9.5px;fill:#6b7280;}' +
    '.isa-box{fill:#fbfcff;stroke:#d6deee;stroke-width:1;}' +
    '.isa-txt{font-size:10.5px;font-weight:700;fill:#3c4356;}' +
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
  state.model.relationships.forEach(function (rel) {
    const g = geo[rel.id];
    if (!g) return;
    const w = g.w, h = g.h, x = rel.x, y = rel.y;
    const pts = [
      (x + w / 2) + ',' + (y + 6),
      (x + w - 6) + ',' + (y + h / 2),
      (x + w / 2) + ',' + (y + h - 6),
      (x + 6) + ',' + (y + h / 2)
    ].join(' ');
    parts.push('<g>');
    parts.push('<polygon class="rel-dia" points="' + pts + '"/>');
    parts.push('<text x="' + (x + w / 2) + '" y="' + (y + h / 2 + 4) + '" text-anchor="middle" font-size="12.5" font-weight="600">' + esc(clipLabel(rel.name, 14)) + '</text>');
    parts.push('</g>');
  });
  function drawSvgAttr(a:Field,ownerKind:string,rootKind:string,rootId:string,ownerEnt:Entity|null) {
    const p = pos[a.id];
    if (!p) return;
    const isWeak = ownerEnt && ownerEnt.weak;
    const extCount = (rootKind === 'entity' && ownerEnt) ? externalIdRelIds(ownerEnt).length : 0;
    const keyCount = ownerKeyStats(rootKind, rootId).total + extCount;
    const singleKey = a.key && keyCount === 1;
    const whiteKey = a.key && keyCount > 1;
    const r = ownerKind === 'attr' ? 6 : 9;
    const cls = ['attr-ball'];
    if (singleKey) cls.push('key');
    if (ownerKind === 'attr') cls.push('child');
    parts.push('<g>');
    if (p.comp) {
      parts.push('<rect class="' + cls.join(' ') + '" x="' + (p.x - 17) + '" y="' + (p.y - 9) + '" width="34" height="18" rx="9" ry="9"/>');
    } else {
      parts.push('<circle class="' + cls.join(' ') + '" cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + r + '"/>');
      if (a.multi) {
        parts.push('<circle fill="none" stroke="' + (singleKey ? '#ffffff' : '#3c4356') + '" stroke-width="1.2" cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + Math.max(3, r - 3) + '"/>');
      }
    }
    const dir = p.direction || 'up';
    const card = a.nocard ? '' : (' (' + (a.multi ? String(a.min || 0) + ',N' : '0,1') + ')');
    const label = esc(a.name) + (card ? '<tspan class="attr-card">' + esc(card) + '</tspan>' : '');
    const txtCls = 'attr-txt' + (a.key ? ' key' : '');
    let tx = p.x, ty = p.y - r - 5, anchor = 'middle';
    if (dir === 'down') { ty = p.y + r + 13; }
    else if (dir === 'left') { tx = p.x - (p.comp ? 21 : r + 5); ty = p.y + 4; anchor = 'end'; }
    else if (dir === 'right') { tx = p.x + (p.comp ? 21 : r + 5); ty = p.y + 4; anchor = 'start'; }
    else { ty = p.y - (p.comp ? 13 : r + 5); }
    tx+=a.labelX||0;ty+=a.labelY||0;
    parts.push('<text class="' + txtCls + '" x="' + tx.toFixed(1) + '" y="' + ty.toFixed(1) + '" text-anchor="' + anchor + '"' +
      (singleKey && isWeak ? ' text-decoration="underline"' : '') + (whiteKey ? ' font-weight="700"' : '') + '>' + label + '</text>');
    parts.push('</g>');
  }
  state.model.entities.forEach(function (ent) {
    ent.attributes.forEach(function (a) {
      drawSvgAttr(a, 'entity', 'entity', ent.id, ent);
      (a.children || []).forEach(function (c) { drawSvgAttr(c, 'attr', 'entity', ent.id, ent); });
    });
  });
  state.model.relationships.forEach(function (rel) {
    rel.attributes.forEach(function (a) {
      drawSvgAttr(a, 'rel', 'relationship', rel.id, null);
      (a.children || []).forEach(function (c) { drawSvgAttr(c, 'attr', 'relationship', rel.id, null); });
    });
  });
  scene.labels.forEach(({x:lx,y:ly,text:txt,role='',isa,total:isTotal})=>{
    if (!isFinite(lx) || !isFinite(ly)) return;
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
type IO={download:(filename:string,content:string,mime:string)=>void}
type UI={toast:(msg:string,kind:string)=>void}
type Picker=(options:{suggestedName:string,types:{description:string,accept:Record<string,string[]>}[]})=>Promise<FileSystemFileHandle>
function json(io:IO,name:string,model:unknown){
  io.download(name+'.json',JSON.stringify(model,null,2),'application/json')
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
    if(kind==='svg')io.download(file,out.svg,'image/svg+xml')
    else if(!await png(out,file,{hd:config.hd,transparent:config.transparent}))return
    ui.toast('已导出 '+kind.toUpperCase(),'ok')
  }catch{ui.toast('导出 '+kind.toUpperCase()+' 失败','err')}
}
Object.assign(window,{nkExport:{build,json,image}})
export {}
