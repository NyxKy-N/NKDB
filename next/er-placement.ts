import {deferPose,clearPose,mountContent,faceMarker} from './marker-position'
import {fields,parentField} from './field-tree'
type Point={x:number,y:number}
type Box=Point&{w:number,h:number}
type Field={id:string,name:string,x?:number|null,y?:number|null,ox?:number,oy?:number,labelX?:number,labelY?:number,labelDir?:string,children?:Field[]}
type Owner={id:string,attributes:Field[]}
type Model={entities:Owner[],relationships:(Owner&{participants?:{entityId:string}[]})[],isas:{parentId:string|null,childIds:string[]}[]}
type Row=Box&{
  ntype:'attr',ownerKind:string,ownerId:string,comp:boolean,manual:boolean,attrId:string,el:HTMLElement,model:Field,name:string,
  mx?:number|null,my?:number|null,ox?:number,oy?:number,dir?:string,lx?:number,ly?:number,
  labelWidth:number,direction?:string
}
export type Cache=Point&{sig:string,rows:Row[],map:Record<string,{dx:number,dy:number,labelWidth?:number}>}
type Geometry=Record<string,Box>
type Context={
  model:Model,groups:import("./attribute-layer").Group[],cache:Record<string,Cache>,fan:boolean,
  deferMarkers?:()=>boolean
  mark:(el:HTMLElement,x:number,y:number,w:number,h:number)=>void
  computeGeo:()=>Geometry
}
declare const nkGeometry:{angles:(n:number,blocked:number[])=>number[]}
declare const nkSize:{attributeWidth:(name:string)=>number}

export function createPlacement(ctx:Context){
  const {computeGeo}=ctx
  function fieldBox(id:string):Box|undefined{return positions[id]}
  /* 属性小球手动拖拽时记录「所属元素的中心」作为锚点；元素移动时小球跟着平移 */
  // The attribute cache holds world centres. Moving a stem updates its
  // row in place, including when its edit target is outside the viewport.
  let positions:Record<string,Row>=Object.create(null)
  function ownerCentre(kind:string,id:string):Point {
    const box=kind==='attr'?positions[id]:computeGeo()[id]
    return box?{x:box.x,y:box.y}:{x:0,y:0}
  }
  function visitBounds(visit:(box:Box)=>void){
    for(const id in positions)visit(positions[id])
  }
  function edgeAnglesByOwner(geo:Geometry) {
    const map:Record<string,number[]> = Object.create(null);
    function addAngle(id:string|null, ang:number) {
      if (!id || !isFinite(ang)) return;
      (map[id] = map[id] || []).push(ang);
    }
    ctx.model.relationships.forEach(function (rel) {
      const rg = geo[rel.id];
      if (!rg) return;
      (rel.participants || []).forEach(function (p) {
        const eg = geo[p.entityId];
        if (!eg) return;
        addAngle(p.entityId, Math.atan2(rg.y - eg.y, rg.x - eg.x));
        addAngle(rel.id, Math.atan2(eg.y - rg.y, eg.x - rg.x));
      });
    });
    ctx.model.isas.forEach(function (isa) {
      const pg = isa.parentId && geo[isa.parentId];
      if (!pg) return;
      const kids = (isa.childIds || []).map(function (cid) { return { cid: cid, g: geo[cid] }; }).filter(function (k) { return k.g; });
      if (!kids.length) return;
      let vx = 0, vy = 0;
      kids.forEach(function (k) { vx += k.g.x - pg.x; vy += k.g.y - pg.y; });
      addAngle(isa.parentId, Math.atan2(vy, vx));
      kids.forEach(function (k) { addAngle(k.cid, Math.atan2(pg.y - k.g.y, pg.x - k.g.x)); });
    });
    return map;
  }


  const drawnAttrs = new WeakMap<HTMLElement,Point&{lx:number,ly:number}>();
  function layoutAttrs(preGeo?:Geometry) {
    const pos:Record<string,Row> = Object.create(null);
    positions=pos
    const {groups:attrGroups,cache:attrLayoutCache,fan}=ctx;
    const geo = preGeo || computeGeo();
    if (!attrGroups.length) return pos;
    const blockedById = edgeAnglesByOwner(geo);
    // Regular grids repeat the same incident angles. Keep exact inputs local to this layout.
    const angleSets = new Map<string, number[]>();
    const index=new Map<string,Field>();
    for(const owner of [...ctx.model.entities,...ctx.model.relationships]){
      for(const a of owner.attributes){
        index.set(a.id,a);
        if(a.children?.length)for(const c of fields(a.children))index.set(c.id,c);
      }
    }
    function ownerBox(kind:string|null, id:string|null) {
      if (!id) return null;
      if (kind === 'attr' && pos[id]) return pos[id];
      return geo[id] || null;
    }
    attrGroups.forEach(function ([k,list,ids,rootId]) {
      const kind = k.split(':')[0];
      const id = k.slice(kind.length + 1);
      const owner = ownerBox(kind, id);
      if (!owner) return;
      const isAttrOwner = kind === 'attr';
      const halfW = (owner.w || 18) / 2;
      const halfH = (owner.h || 18) / 2;
      const n = list.length;
      const baseRx = halfW + (isAttrOwner ? 30 : 54);
      const baseRy = halfH + (isAttrOwner ? 26 : 46);
      const blocked = !isAttrOwner ? (blockedById[id] || []) : [];
      const edgeSig = blocked.map(function (a) { return Math.round(a * 4); }).sort().join(',');
      const root = isAttrOwner && geo[rootId];
      const branch = root ? Math.atan2(owner.y-root.y,owner.x-root.x) : 0;
      const sig = [owner.w,owner.h,edgeSig,fan,Math.round(branch*32)].join('|');
      let cache = attrLayoutCache[k];
      // Check just the inputs affecting placement. During a drag most owners
      // keep the same centers and never need a DOM measurement or write.
      const valid = cache && cache.sig===sig && cache.rows.length===n && cache.rows.every((rec,i)=>{
        const a=index.get(ids[i]);
        return a && rec.el===list[i] && rec.attrId===a.id && rec.name===a.name &&
          rec.mx===a.x && rec.my===a.y && rec.ox===a.ox && rec.oy===a.oy &&
          rec.dir===a.labelDir && rec.lx===a.labelX && rec.ly===a.labelY &&
          rec.comp===!!a.children?.length;
      });
      if (valid && cache.x===owner.x && cache.y===owner.y) {
        for(const rec of cache.rows){
          rec.model=index.get(rec.attrId)!;
          pos[rec.attrId]=rec;
        }
        return;
      }
      cache=attrLayoutCache[k]={sig,x:owner.x,y:owner.y,rows:[],map:valid?cache.map:Object.create(null)};
      let openAngles:number[]|undefined;
      const autoRecs:(Point&{labelWidth:number})[] = [];
      // Manual positions win even when their attribute follows an automatic one.
      if(!valid)for(let i=0;i<ids.length;i++){
        const a=index.get(ids[i]);
        if(a?.x==null||a.y==null)continue;
        autoRecs.push({x:a.x+owner.x-(a.ox??owner.x),y:a.y+owner.y-(a.oy??owner.y),
                       labelWidth:nkSize.attributeWidth(a.name)});
      }
      list.forEach(function (el, i) {
        const attrId = ids[i];
        const a = index.get(attrId);
        if(!a)return;
        const comp = !!(a && a.children && a.children.length);
        const w = comp ? 34 : (isAttrOwner ? 12 : 18);
        const retained=cache.map[attrId];
        let cx:number, cy:number, manual = false;
        if (a && a.x != null && a.y != null) {
          /* 手动拖过的属性：坐标以「拖动时所属元素的中心」为锚点，元素移动时同步位移 */
          const baseX = a.ox != null ? a.ox : owner.x;
          const baseY = a.oy != null ? a.oy : owner.y;
          cx = a.x + (owner.x - baseX);
          cy = a.y + (owner.y - baseY);
          manual = true;
        } else if (cache.map[attrId]) {
          cx = owner.x + cache.map[attrId].dx; cy = owner.y + cache.map[attrId].dy;
        } else if (isAttrOwner) {
          /* 子属性：沿「实体 → 复合属性」向外的方向排成一小簇 */
          const root = geo[rootId] || owner;
          let ox = owner.x - root.x, oy = owner.y - root.y;
          const ol = Math.hypot(ox, oy) || 1;
          ox /= ol; oy /= ol;
          const px = -oy, py = ox;
          const pair=Math.floor(i/2), side=i%2===0?1:-1;
          const dist=fan?84+Math.floor(i/5)*96:72;
          const spread=(pair+.5)*54*side;
          cx = owner.x + ox * dist + px * spread;
          cy = owner.y + oy * dist + py * spread;
          if(fan){
            const theta=branch+[0,-.58,.58,-1.16,1.16][i%5];
            cx=owner.x+Math.cos(theta)*dist;cy=owner.y+Math.sin(theta)*dist;
          }
          cache.map[attrId] = { dx: cx - owner.x, dy: cy - owner.y };
        } else {
          if (!openAngles) {
            const key = n + ':' + blocked.join(',');
            openAngles = angleSets.get(key);
            if (!openAngles) {
              openAngles = nkGeometry.angles(n, blocked);
              if (angleSets.size < 128) angleSets.set(key, openAngles);
            }
          }
          const ang = openAngles[i] != null ? openAngles[i] : (-Math.PI / 2 + (i * Math.PI * 2) / n);
          const scale=Math.max(1,(i+1)*84/(Math.PI*(baseRx+baseRy)));
          cx = owner.x + Math.cos(ang) * baseRx * scale;
          cy = owner.y + Math.sin(ang) * baseRy * scale;
          cache.map[attrId] = { dx: cx - owner.x, dy: cy - owner.y };
        }
        const labelWidth=retained?.labelWidth??nkSize.attributeWidth(a.name);
        // Place only the newcomer. Earlier siblings retain their offsets.
        if (!manual && !retained) {
          const startX=cx,startY=cy,angle=Math.atan2(cy-owner.y,cx-owner.x);
          for (let step = 0; step < 2 * n; step++) {
            const clash = autoRecs.some(function (prev) {
              const gap = Math.max(70, (labelWidth + prev.labelWidth) / 2 + 38);
              return Math.abs(prev.x - cx) < gap && Math.abs(prev.y - cy) < 38;
            });
            if (!clash) break;
            const radius=44*(step+1);
            cx=startX+Math.cos(angle)*radius;
            cy=startY+Math.sin(angle)*radius;
          }
          cache.map[attrId] = { dx: cx - owner.x, dy: cy - owner.y, labelWidth };
        }
        const rec:Row = { ntype: 'attr', ownerKind:kind,ownerId:id,x: cx, y: cy, w, h: isAttrOwner ? 12 : 18, comp, manual, attrId, el, model:a,
          name:a.name,mx:a.x,my:a.y,ox:a.ox,oy:a.oy,dir:a.labelDir,lx:a.labelX,ly:a.labelY,labelWidth };
        pos[attrId] = rec;
        position(rec,owner);
        cache.rows.push(rec);
        if(!manual)autoRecs.push(rec);
      });
    });
    return pos;
  }
  function position(rec:Row,owner:Point){
      const el=rec.el
      const dx=rec.x-owner.x,dy=rec.y-owner.y
      let dir = Math.abs(dy) >= Math.abs(dx) ? (dy >= 0 ? 'down' : 'up') : (dx >= 0 ? 'right' : 'left');
      /* Keep composite names perpendicular to the child branch. */
      if (rec.comp) dir = Math.abs(dx) > Math.abs(dy) ? 'up' : 'right';
      const nextDir=rec.model.labelDir||dir;rec.direction=nextDir;
      const deferred=!drawnAttrs.has(el)&&ctx.deferMarkers?.()
      faceMarker(el,nextDir)
      const lx=rec.model.labelX||0, ly=rec.model.labelY||0;
      const x=Math.round(rec.x-rec.w/2), y=Math.round(rec.y-rec.h/2);
      const prev=drawnAttrs.get(el);
      if(prev ? prev.lx!==lx || prev.ly!==ly : lx||ly){
        // Default captions have no offset. Avoid creating an inline style,
        // transform layer and mutation record for each label on first paint.
        if(lx||ly)mountContent(el)
        const label=el.firstElementChild as HTMLElement|null
        if(label&&(lx||ly))label.style.translate=lx+'px '+ly+'px'
        else if(label?.hasAttribute('style'))label.style.removeProperty('translate')
      }
      ctx.mark(el,x,y,rec.w,rec.h)
      if(!prev || prev.x!==x || prev.y!==y){
        // Keep offscreen markers in the spatial index without forcing unique
        // inline style resolution for the whole collaboration seed.
        if(deferred)deferPose(el,x,y)
        else {
          clearPose(el)
          el.style.transform='translate('+x+'px,'+y+'px)'
        }
      }
      if(!prev || prev.x!==x || prev.y!==y || prev.lx!==lx || prev.ly!==ly)
        drawnAttrs.set(el,{x,y,lx,ly});
  }
  // Explicit local layout: a selected subattribute scopes the operation to
  // its own branch. Coordinates use the same anchored format as hand drags.
  function spreadAttributes(selected:string[],fieldId:string|null,mode:string){
    const geometry=computeGeo(),chosen=new Set(selected)
    const owners=[...ctx.model.entities,...ctx.model.relationships].filter(o=>chosen.has(o.id))
    const clusters:{ownerId:string,owner:Box,root:Box,fields:Field[]}[]=[]
    for(const n of owners){
      const parent=fieldId&&parentField(n.attributes,fieldId)
      if(parent&&positions[parent.id]){
        clusters.push({ownerId:n.id,owner:positions[parent.id],root:geometry[n.id],fields:parent.children!})
      }else if(n.attributes.length)clusters.push({ownerId:n.id,owner:geometry[n.id],root:geometry[n.id],fields:n.attributes})
    }
    const movable=new Set(clusters.flatMap(g=>g.fields.map(a=>a.id)))
    const obstacles=new Map<string,Box[]>()
    function cells(b:Box,add=false){
      if(!Number.isSafeInteger(Math.floor(b.x))||!Number.isSafeInteger(Math.floor(b.y)))return false
      for(let i=Math.floor((b.x-b.w/2)/240);i<=Math.floor((b.x+b.w/2)/240);i++)
        for(let j=Math.floor((b.y-b.h/2)/240);j<=Math.floor((b.y+b.h/2)/240);j++){
          const key=i+':'+j
          const list=obstacles.get(key)
          if(add){if(!list)obstacles.set(key,[b]);else list.push(b)}
          else if(list?.some(a=>Math.abs(a.x-b.x)*2<a.w+b.w&&Math.abs(a.y-b.y)*2<a.h+b.h))return true
        }
      return false
    }
    for(const b of Object.values(geometry))cells(b,true)
    for(const a of Object.values(positions))if(!movable.has(a.attrId))
      cells({x:a.x,y:a.y,w:Math.min(800,a.labelWidth+45),h:48},true)
    const blocked=edgeAnglesByOwner(geometry)
    for(const {ownerId,owner,root,fields} of clusters){
      const n=fields.length
      const w=fields.reduce((v,a)=>Math.max(v,Math.min(800,nkSize.attributeWidth(a.name)+52)),98)
      const row=mode==='row',column=mode==='column',fan=mode==='fan'
      const direction=owner===root?-Math.PI/2:Math.atan2(owner.y-root.y,owner.x-root.x)
      const radius=Math.max(owner.w/2+68,n*w/(fan?Math.PI:Math.PI*2))
      const blockedAngles=blocked[ownerId||'']||[]
      let best:Box[]=[],score=Infinity
      for(let trial=0;trial<24;trial++){
        const turn=trial%8,extra=Math.floor(trial/8)*60
        const batch:Box[]=[]
        let cost=extra*.01+trial*.001
        for(let i=0;i<n;i++){
          const slot=i-(n-1)/2
          const angle=direction+slot*(fan?Math.PI:Math.PI*2)/n+turn*Math.PI/4
          let dx=Math.cos(angle)*(radius+extra),dy=Math.sin(angle)*(radius+extra)
          if(row){dx=slot*w;dy=(turn%2?1:-1)*(owner.h/2+72+extra+Math.floor(turn/2)*50)}
          if(column){dx=(turn%2?1:-1)*(owner.w/2+w/2+30+extra+Math.floor(turn/2)*50);dy=slot*54}
          const box={x:Math.round(owner.x+dx),y:Math.round(owner.y+dy),w,h:48}
          if(cells(box))cost+=100
          if(blockedAngles.some(a=>Math.cos(a-Math.atan2(dy,dx))>.98))cost+=10
          batch.push(box)
        }
        if(cost<score){score=cost;best=batch}
        if(!score)break
      }
      fields.forEach((a,i)=>{
        const {x,y}=best[i]
        Object.assign(a,{x,y,ox:owner.x,oy:owner.y})
        cells(best[i],true)
      })
    }
  }
  function siblingPositions(id:string){
    const row=positions[id]
    if(!row)return []
    const {ownerKind,ownerId}=row
    const parent=ownerKind==='attr'?positions[ownerId]:computeGeo()[ownerId]
    const rows=ctx.cache[ownerKind+':'+ownerId]?.rows||[]
    const points=rows.filter(v=>v.attrId!==id).map(v=>({x:v.x,y:v.y}))
    if(parent)points.push({x:parent.x,y:parent.y})
    return points
  }
  return {fieldBox,ownerCentre,layoutAttrs,drawnAttrs,visitBounds,siblingPositions,spreadAttributes}
}
