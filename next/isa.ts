declare const WS:{t:(en:string,it:string,zh:string)=>string}
import type {ScenePath} from './edges'
type Isa={id:string,parentId:string|null,childIds:string[],totality?:string,exclusivity?:string}
type Box={x:number,y:number,w:number,h:number}
type Line=(x:number,y:number,u:number,v:number,kind:string)=>SVGLineElement
function constraint(isa:Isa){return (isa.totality||'t')+','+(isa.exclusivity||'e')}
function clamp(n:number,min:number,max:number){return Math.max(min,Math.min(max,n))}
// Use one geometry calculation for Canvas, pointer previews and vector export.
function geometry(isa:Isa,geo:Record<string,Box>,
  line:(x:number,y:number,u:number,v:number,kind:string)=>void,curve:(d:string)=>void){
    if (!isa.parentId) return;
    const par = geo[isa.parentId];
    if (!par) return;
    const kids = isa.childIds.map(function (cid) { return geo[cid]; }).filter(Boolean);
    let vx = 0, vy = 0;
    kids.forEach(function (k) { vx += k.x - par.x; vy += k.y - par.y; });
    if (!kids.length) { vx = 0; vy = 1; }
    const vertical = Math.abs(vy) >= Math.abs(vx);
    const sign = (vertical ? vy : vx) >= 0 ? 1 : -1;
    const ux = vertical ? 0 : sign, uy = vertical ? sign : 0;
    const px = -uy, py = ux;
    const ax = par.x + (vertical ? 0 : sign * (par.w / 2 + 1));
    const ay = par.y + (vertical ? sign * (par.h / 2 + 1) : 0);
    const TW = 8.5, TD = 15;
    const points=[
      ax + ',' + ay,
      (ax + ux * TD + px * TW) + ',' + (ay + uy * TD + py * TW),
      (ax + ux * TD - px * TW) + ',' + (ay + uy * TD - py * TW)
    ].join(' ')
    const d='M'+points+'Z'
    const projs = kids.map(function (k) {
      const halfAlong = vertical ? (k.h || 64) / 2 : (k.w || 160) / 2;
      const along = (k.x - ax) * ux + (k.y - ay) * uy;
      return {
        k: k,
        along: along,
        nearAlong: along - halfAlong,
        off: (k.x - ax) * px + (k.y - ay) * py
      };
    });
    const fwd = projs.filter(function (o) { return o.nearAlong > TD + 14; });
    let busDist = TD + 28;
    if (fwd.length) {
      const minNear = fwd.reduce((min,o)=>Math.min(min,o.nearAlong),Infinity);
      busDist = clamp(Math.round((TD + minNear) * 0.48), TD + 18, 128);
    }
    const bx = ax + ux * busDist, by = ay + uy * busDist;
    line(ax + ux * TD, ay + uy * TD, bx, by, 'isa');
    if (projs.length) {
      const forwardDrops: {t:number,x:number,y:number,r:number}[] = [];
      const sideDrops: {tx:number,ty:number,sideSign:number}[] = [];
      projs.forEach(function (o) {
        const k = o.k;
        const hw = (k.w || 160) / 2, hh = (k.h || 64) / 2;
        if (o.nearAlong >= busDist) {
          const tx = vertical ? k.x : (sign > 0 ? k.x - hw : k.x + hw);
          const ty = vertical ? (sign > 0 ? k.y - hh : k.y + hh) : k.y;
          forwardDrops.push({ r:0, t: o.off, x: tx, y: ty });
        } else {
          const sideSign = (o.off >= 0 ? -1 : 1) * (vertical ? -sign : sign);
          const tx = vertical ? (k.x + sideSign * hw) : k.x;
          const ty = vertical ? k.y : (k.y + sideSign * hh);
          sideDrops.push({ tx: tx, ty: ty, sideSign: sideSign });
        }
      });
      forwardDrops.forEach(function (d) {
        const jx = bx + px * d.t, jy = by + py * d.t;
        const dLen = Math.hypot(d.x - jx, d.y - jy);
        d.r = (Math.abs(d.t) > 6 && dLen > 14) ? Math.min(8, Math.abs(d.t) * 0.45, dLen * 0.45) : 0;
      });
      const allBusT = [0].concat(forwardDrops.map(function (d) { return d.t; }));
      const tMin = allBusT.reduce((a,b)=>Math.min(a,b),0), tMax = allBusT.reduce((a,b)=>Math.max(a,b),0);
      const minDrop = forwardDrops.find(function (d) { return d.t === tMin; });
      const maxDrop = forwardDrops.find(function (d) { return d.t === tMax; });
      const trimMin = (minDrop && tMin < 0) ? minDrop.r : 0;
      const trimMax = (maxDrop && tMax > 0) ? maxDrop.r : 0;
      if ((tMax - trimMax) - (tMin + trimMin) > 0.5) {
        line(bx + px * (tMin + trimMin), by + py * (tMin + trimMin), bx + px * (tMax - trimMax), by + py * (tMax - trimMax), 'isa');
      }
      forwardDrops.forEach(function (d) {
        const jx = bx + px * d.t, jy = by + py * d.t;
        if (d.r > 0) {
          const sDir = d.t > 0 ? -1 : 1;
          const pStart = { x: jx + px * sDir * d.r, y: jy + py * sDir * d.r };
          const pEnd = { x: jx + ux * d.r, y: jy + uy * d.r };
          curve('M' + pStart.x.toFixed(1) + ',' + pStart.y.toFixed(1) +
            ' Q' + jx.toFixed(1) + ',' + jy.toFixed(1) + ' ' + pEnd.x.toFixed(1) + ',' + pEnd.y.toFixed(1) +
            ' L' + d.x.toFixed(1) + ',' + d.y.toFixed(1));
        } else {
          line(jx, jy, d.x, d.y, 'isa');
        }
      });
      sideDrops.forEach(function (d) {
        const c1x = vertical ? (d.tx + d.sideSign * 16) : bx;
        const c1y = vertical ? by : (d.ty + d.sideSign * 16);
        const c2x = vertical ? c1x : d.tx;
        const c2y = vertical ? d.ty : c1y;
        curve('M' + bx.toFixed(1) + ',' + by.toFixed(1) +
          ' L' + c1x.toFixed(1) + ',' + c1y.toFixed(1) +
          ' L' + c2x.toFixed(1) + ',' + c2y.toFixed(1) +
          ' L' + d.tx.toFixed(1) + ',' + d.ty.toFixed(1));
      });
    }
    // Constraint label (t,e): anchored cleanly beside the trunk midpoint.
    const trunkMid = TD + Math.max(12, Math.min(20, (busDist - TD) / 2));
    const x=Math.round(ax+ux*trunkMid+px*24),y=Math.round(ay+uy*trunkMid+py*24)
    return {points,d,x,y}
}
function canvasGeometry(isa:Isa,geo:Record<string,Box>){
  const segments:string[]=[]
  const shape=geometry(isa,geo,(x,y,u,v)=>{segments.push('M'+x+','+y+'L'+u+','+v)},d=>{segments.push(d)})
  if(shape)return {...shape,segments}
}
function draw(isas:Isa[],geo:Record<string,Box>,selectedNode:{ntype:string,id:string}|null,
  batch:DocumentFragment,labels:DocumentFragment,svgLine:Line,record?:{labels:{x:number,y:number,text:string,isa:true}[],createElementNS:(ns:string,tag:string)=>SVGElement},paths?:ScenePath[],retained?:WeakMap<HTMLElement,HTMLElement>){
  const scene:{id:string,d:string,filled:boolean}[]=[]
  const factory=record||document
  isas.forEach(function (isa) {
    function line(x:number,y:number,u:number,v:number,kind:string){
      const shape=svgLine(x,y,u,v,kind)
      if(!record){
        shape.dataset.isa=isa.id
        scene.push({id:isa.id,d:'M'+x+','+y+'L'+u+','+v,filled:false})
      }
      batch.appendChild(shape)
    }
    function curve(d:string){
      const path=factory.createElementNS('http://www.w3.org/2000/svg','path')
      path.setAttribute('d',d)
      path.setAttribute('class','e-line isa')
      path.setAttribute('fill','none')
      if(!record){
        path.dataset.isa=isa.id
        scene.push({id:isa.id,d,filled:false})
      }
      batch.appendChild(path)
    }
    const shape=paths?canvasGeometry(isa,geo):geometry(isa,geo,line,curve)
    if(!shape)return
    const {x,y,d,points}=shape
    const selected = selectedNode && selectedNode.ntype === 'isa' && selectedNode.id === isa.id;
    if(!record)scene.push({id:isa.id,d,filled:true})
    if(!paths){
      const tri=factory.createElementNS('http://www.w3.org/2000/svg','polygon')
      tri.setAttribute('points',points)
      tri.setAttribute('class','e-isa-tri')
      tri.dataset.isa=isa.id
      batch.appendChild(tri)
    }
    if(record){record.labels.push({x,y,text:'('+constraint(isa)+')',isa:true});return}
    const lab = document.createElement('button');
    lab.type = 'button';
    lab.className = 'isa-label' + (selected ? ' selected' : '');
    lab.setAttribute('data-node', isa.id);
    lab.setAttribute('data-ntype', 'isa');
    lab.setAttribute('aria-label', WS.t('Select generalization ','Seleziona generalizzazione ','选择泛化约束 ') + constraint(isa));
    lab.textContent = '(' + constraint(isa) + ')';
    lab.style.left=x+'px'
    lab.style.top=y+'px'
    labels.appendChild(lab);
    if(paths&&'segments' in shape&&Array.isArray(shape.segments)){
      const triangle:ScenePath={d,role:'triangle'}
      const bus:ScenePath[]=shape.segments.map(d=>({d,role:'isa'}))
      for(const path of bus)scene.push({id:isa.id,d:path.d,filled:false})
      triangle.branch={
        owners:[isa.parentId!,...isa.childIds],count:1+bus.length,
        move(id,center){
          const box=geo[id]
          if(!box)return false
          box.x=center.x;box.y=center.y
          const next=canvasGeometry(isa,geo)
          // An orientation change can introduce or remove the crossbar.
          // Rebuild the scene if the worker slot count has changed.
          if(!next||bus.length!==next.segments.length)return false
          triangle.d=next.d
          for(let i=0;i<bus.length;i++)bus[i].d=next.segments[i]
          // An equal label may have been reconciled onto a previously focused
          // button. Move that retained control, not the discarded draft.
          const visible=retained?.get(lab)??lab
          visible.style.left=next.x+'px';visible.style.top=next.y+'px'
          return true
        }
      }
      paths.push(triangle,...bus)
    }
  });
  return scene
}
const nkIsa={draw,constraint}
export type { nkIsa }
Object.assign(window,{nkIsa})
export {}
