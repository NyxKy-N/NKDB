type Field={name:string,children?:Field[],composite?:boolean,x?:number|null,y?:number|null,ox?:number|null,oy?:number|null}
type Node={id:string,name:string,x:number,y:number,attributes:Field[]}
type Relation=Node&{participants:{entityId:string,entity?:string}[]}
type Diagram={entities:Node[],relationships:Relation[],isas:{parentId:string|null,childIds:string[]}[]}
type Point={x:number,y:number}
type Footprint={w:number,h:number,hx:number,hy:number}
type Bucket={rel:Relation,idx:number,ids:string[],lo:number,hi:number}
type Entry=Omit<Bucket,'lo'|'hi'>&{want:number,leftKey:number,h:number}
type Placement={o:Entry,y:number}
type Box={kind:string,id:string,cx:number,cy:number,hw:number,hh:number}

// All calculation is in world coordinates. No editor or DOM reads here.
export function arrange(model:Diagram,geo:Record<string,{w:number,h:number}>,locked:(id:string)=>boolean,width:(name:string)=>number,kernel?:WebAssembly.Instance){
  const ents=model.entities
  if(!ents.length)return
  function estimateHalo(node:Node,w:number,h:number) {
    const list = (node && node.attributes) || [];
    if (!list.length) return { hx: 20, hy: 18 };
    const n = list.length;
    const rx = w / 2 + 54;
    const ry = h / 2 + 46;
    const scale = Math.max(1, (n * 84) / (Math.PI * (rx + ry)));
    const hasComp = list.some(function (a) { return a.composite || (a.children && a.children.length); });
    const maxName = list.reduce(function (m, a) { return Math.max(m, String(a.name || '').length); }, 4);
    const labelPad = Math.min(82, 34 + maxName * 4);
    const compPad = hasComp ? 40 : 0;
    return {
      hx: Math.round(rx * scale + labelPad + compPad - w / 2),
      hy: Math.round(ry * scale + 34 + compPad - h / 2)
    };
  }
  const byId:Record<string,Footprint&{id:string}> = Object.create(null);
  ents.forEach(function (e) {
    const g = geo[e.id];
    const w = g ? g.w : 180, h = g ? g.h : 64;
    const hl = estimateHalo(e, w, h);
    byId[e.id] = { id: e.id, w: w, h: h, hx: hl.hx, hy: hl.hy };
  });
  const relMeta:Record<string,Footprint> = Object.create(null);
  model.relationships.forEach(function (rel) {
    const g = geo[rel.id];
    const w = (g && g.w) || width(rel.name);
    const h = (g && g.h) || 92;
    const hl = estimateHalo(rel, w, h);
    relMeta[rel.id] = { w: w, h: h, hx: hl.hx, hy: hl.hy };
  });

  /* 1. ISA hierarchy */
  const parentOf:Record<string,string> = Object.create(null), childrenOf:Record<string,string[]> = Object.create(null);
  model.isas.forEach(function (isa) {
    const parent=isa.parentId
    if (!parent || !byId[parent]) return;
    (isa.childIds || []).forEach(function (cid) {
      if (!byId[cid] || parentOf[cid]) return;
      parentOf[cid] = parent;
      (childrenOf[parent] = childrenOf[parent] || []).push(cid);
    });
  });
  const depth:Record<string,number> = Object.create(null);
  function setDepth(id:string,d:number) {
    const pending=[{id,d}]
    while(pending.length){
      const current=pending.pop()!
      if(depth[current.id]!=null)continue
      depth[current.id]=current.d
      for(const child of childrenOf[current.id]??[])pending.push({id:child,d:current.d+1})
    }
  }
  ents.forEach(function (e) { if (!parentOf[e.id]) setDepth(e.id, 0); });
  ents.forEach(function (e) { if (depth[e.id] == null) setDepth(e.id, 0); });

  /* 2. adjacency (relationships + ISA) */
  const adj:Record<string,string[]> = Object.create(null);
  ents.forEach(function (e) { adj[e.id] = []; });
  function linkRel(a:string,b:string) {
    if (!a || !b || a === b || !adj[a] || !adj[b]) return;
    if (adj[a].indexOf(b) < 0) adj[a].push(b);
    if (adj[b].indexOf(a) < 0) adj[b].push(a);
  }
  model.relationships.forEach(function (rel) {
    const ids:string[] = [];
    (rel.participants || []).forEach(function (p) {
      const id = p && (p.entityId || p.entity);
      if (id && byId[id] && ids.indexOf(id) < 0) ids.push(id);
    });
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) linkRel(ids[i], ids[j]);
  });
  model.isas.forEach(function (isa) {
    const parent=isa.parentId
    if (!parent || !byId[parent]) return;
    (isa.childIds || []).forEach(function (cid) { if (byId[cid]) linkRel(parent, cid); });
  });

  /* 3. BFS levels: ISA roots seed, enforce ISA children strictly rightward */
  const level:Record<string,number> = Object.create(null);
  function spread(startId:string,startLevel:number) {
    if (!byId[startId] || level[startId] != null) return;
    level[startId] = startLevel;
    const q = [startId];
    for (let qi = 0; qi < q.length; qi++) {
      const id = q[qi];
      (adj[id] || []).forEach(function (n) {
        if (level[n] == null) { level[n] = level[id] + 1; q.push(n); }
      });
    }
  }
  const seeds = ents.filter(function (e) { return !parentOf[e.id]; });
  (seeds.length ? seeds : ents.slice(0, 1)).forEach(function (e) { spread(e.id, depth[e.id] || 0); });
  ents.forEach(function (e) { if (level[e.id] == null) spread(e.id, 0); });
  for (let pass = 0; pass < ents.length; pass += 1) {
    let changed = false;
    model.isas.forEach(function (isa) {
      const parent=isa.parentId
    if (!parent || !byId[parent]) return;
      (isa.childIds || []).forEach(function (cid) {
        if (isa.parentId && byId[cid] && level[isa.parentId] != null && level[cid] <= level[isa.parentId]) {
          level[cid] = level[isa.parentId] + 1;
          changed = true;
        }
      });
    });
    if (!changed) break;
  }

  /* 4. Group into columns + 4-sweep barycenter ordering to minimize edge crossings */
  const levels:string[][] = [];
  ents.forEach(function (e) {
    const d = level[e.id] || 0;
    (levels[d] = levels[d] || []).push(e.id);
  });
  for (let d = 0; d < levels.length; d++) if (!levels[d]) levels[d] = [];
  for (let sweep = 0; sweep < 4; sweep += 1) {
    const rankOf:Record<string,number> = Object.create(null);
    levels.forEach(function (ids) {
      ids.forEach(function (id, idx) { rankOf[id] = idx; });
    });
    const dirs = sweep % 2 === 0
      ? levels.map(function (_, i) { return i; })
      : levels.map(function (_, i) { return levels.length - 1 - i; });
    dirs.forEach(function (d) {
      const ids = levels[d];
      if (ids.length <= 1) return;
      ids.sort(function (a, b) {
        const na = (adj[a] || []).filter(function (x) { return level[x] !== d; });
        const nb = (adj[b] || []).filter(function (x) { return level[x] !== d; });
        const ba = na.length ? na.reduce(function (s, x) { return s + (rankOf[x] || 0); }, 0) / na.length : rankOf[a];
        const bb = nb.length ? nb.reduce(function (s, x) { return s + (rankOf[x] || 0); }, 0) / nb.length : rankOf[b];
        return ba - bb || rankOf[a] - rankOf[b];
      });
    });
  }

  /* 5. Dynamic column & row coordinates respecting true node+attribute halos */
  const colFootW = levels.map(function (ids) {
    return Math.max.apply(null, ids.map(function (id) { return byId[id].w + byId[id].hx * 2; }).concat([200]));
  });
  const buckets:Record<string,Bucket[]> = Object.create(null);
  model.relationships.forEach(function (rel, idx) {
    const ids:string[] = [];
    (rel.participants || []).forEach(function (p) {
      const id = p && (p.entityId || p.entity);
      if (id && byId[id] && ids.indexOf(id) < 0) ids.push(id);
    });
    const lv = ids.map(function (id) { return level[id] || 0; });
    const lo = lv.length ? Math.min.apply(null, lv) : 0;
    const hi = lv.length ? Math.max.apply(null, lv) : lo;
    const lane = lo < levels.length - 1 ? lo : Math.max(0, levels.length - 1);
    (buckets[lane] = buckets[lane] || []).push({ rel: rel, idx: idx, ids: ids, lo: lo, hi: hi });
  });
  const gutterW = levels.map(function (_, d) {
    const list = buckets[d] || [];
    const maxRelW = list.reduce(function (m, o) {
      const rm = relMeta[o.rel.id];
      return Math.max(m, rm ? rm.w + rm.hx * 2 : 180);
    }, 160);
    const isaOut = model.isas.some(function (isa) { return isa.parentId!=null&&level[isa.parentId] === d; });
    return Math.max(isaOut ? 170 : 120, maxRelW + 84);
  });
  const centersX:number[] = [];
  let cursorX = 0;
  levels.forEach(function (_, d) {
    centersX[d] = cursorX + colFootW[d] / 2;
    cursorX += colFootW[d] + (gutterW[d] || 180);
  });

  const pos:Record<string,Point> = Object.create(null);
  const ROW_GAP = 54;
  levels.forEach(function (ids, d) {
    const heights = ids.map(function (id) { return byId[id].h + byId[id].hy * 2; });
    const total = heights.reduce(function (s, h) { return s + h; }, 0) + Math.max(0, ids.length - 1) * ROW_GAP;
    let yCursor = -total / 2;
    ids.forEach(function (id, idx) {
      const halfFull = heights[idx] / 2;
      pos[id] = { x: centersX[d], y: yCursor + halfFull };
      yCursor += heights[idx] + ROW_GAP;
    });
  });

  /* 6. Position relationship diamonds in empty gutter lanes with crossing minimization */
  function segCross(a:Point,b:Point,c:Point,d:Point) {
    const rx = b.x - a.x, ry = b.y - a.y, sx = d.x - c.x, sy = d.y - c.y;
    const den = rx * sy - ry * sx;
    if (Math.abs(den) < 1e-9) return false;
    const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / den;
    const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / den;
    return t > 0.04 && t < 0.96 && u > 0.04 && u < 0.96;
  }
  function clipFrom(cx:number,cy:number,ex:number,ey:number,hw:number,hh:number) {
    const dx = ex - cx, dy = ey - cy;
    if (!dx && !dy) return { x: cx, y: cy };
    const tx = dx ? hw / Math.abs(dx) : Infinity;
    const ty = dy ? hh / Math.abs(dy) : Infinity;
    const t = Math.min(1, tx, ty);
    return { x: cx + dx * t, y: cy + dy * t };
  }
  function permute(list:Entry[]):Entry[][] {
    if (list.length <= 1) return [list.slice()];
    const out:Entry[][] = [];
    list.forEach(function (item, i) {
      const rest = list.slice(0, i).concat(list.slice(i + 1));
      permute(rest).forEach(function (tail) { out.push([item].concat(tail)); });
    });
    return out;
  }
  function segHitsBox(a:Point,b:Point,cx:number,cy:number,hw:number,hh:number) {
    for (let i = 1; i <= 9; i += 1) {
      const t = i / 10;
      const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
      if (Math.abs(x - cx) < hw && Math.abs(y - cy) < hh) return true;
    }
    return false;
  }
  const relCenter:Record<string,{cx:number,cy:number}> = Object.create(null);
  Object.keys(buckets).forEach(function (key) {
    const lane = parseInt(key, 10) || 0;
    const laneX = centersX[lane] + colFootW[lane] / 2 + gutterW[lane] / 2;
    const items = buckets[key].map(function (o) {
      const ys = o.ids.map(function (id) { return pos[id].y; });
      let want = ys.length ? ys.reduce(function (s, y) { return s + y; }, 0) / ys.length : 0;
      // If spanning intermediate column(s), nudge want into clear corridor if an intermediate entity blocks center Y
      if (o.hi - o.lo >= 2) {
        const blockers:number[] = [];
        for (let mid = o.lo + 1; mid < o.hi; mid += 1) {
          (levels[mid] || []).forEach(function (eid) { blockers.push(pos[eid].y); });
        }
        if (blockers.some(function (by) { return Math.abs(by - want) < 90; })) {
          const minBy = Math.min.apply(null, blockers);
          const maxBy = Math.max.apply(null, blockers);
          want = (Math.abs(want - (minBy - 140)) <= Math.abs(want - (maxBy + 140))) ? minBy - 140 : maxBy + 140;
        }
      }
      const leftIds = o.ids.slice().sort(function (a, b) { return pos[a].x - pos[b].x || pos[a].y - pos[b].y; });
      const leftKey = leftIds.length ? pos[leftIds[0]].y : want;
      const rm = relMeta[o.rel.id] || { w: 160, h: 92, hx: 20, hy: 18 };
      return { rel: o.rel, idx: o.idx, ids: o.ids, want: want, leftKey: leftKey, h: rm.h + rm.hy * 2 };
    });
    const arr = items.sort(function (a, b) { return a.leftKey - b.leftKey || a.want - b.want || a.idx - b.idx; });
    function layoutOrder(seq:Entry[]) {
      const ys = seq.map(function (o) { return o.want; });
      for (let i = 1; i < ys.length; i += 1) {
        const minGap = (seq[i - 1].h + seq[i].h) / 2 + 34;
        if (ys[i] < ys[i - 1] + minGap) ys[i] = ys[i - 1] + minGap;
      }
      const got = ys.reduce(function (sum, y) { return sum + y; }, 0) / ys.length;
      const wantAvg = seq.reduce(function (sum, o) { return sum + o.want; }, 0) / seq.length;
      const shift = wantAvg - got;
      return seq.map(function (o, i) { return { o: o, y: ys[i] + shift }; });
    }
    function scoreOrder(placed:Placement[]) {
      const spokes:{rel:string,eid:string,a:Point,b:Point,relIds:string[]}[] = [];
      placed.forEach(function (p) {
        p.o.ids.forEach(function (eid) {
          if (!byId[eid]) return;
          const a = clipFrom(laneX, p.y, pos[eid].x, pos[eid].y, 80, 46);
          const b = clipFrom(pos[eid].x, pos[eid].y, laneX, p.y, byId[eid].w / 2 + 6, byId[eid].h / 2 + 6);
          spokes.push({ rel: p.o.rel.id, eid: eid, a: a, b: b, relIds: p.o.ids });
        });
      });
      let cross = 0, boxHits = 0, dev = 0;
      placed.forEach(function (p) { dev += Math.abs(p.y - p.o.want) * 0.02; });
      for (let i = 0; i < spokes.length; i += 1) {
        for (let j = i + 1; j < spokes.length; j += 1) {
          if (spokes[i].rel === spokes[j].rel || spokes[i].eid === spokes[j].eid) continue;
          if (segCross(spokes[i].a, spokes[i].b, spokes[j].a, spokes[j].b)) cross += 1;
        }
      }
      spokes.forEach(function (s) {
        Object.keys(byId).forEach(function (eid) {
          if (eid === s.eid || s.relIds.indexOf(eid) >= 0) return;
          const g = byId[eid];
          if (segHitsBox(s.a, s.b, pos[eid].x, pos[eid].y, g.w / 2 + g.hx * 0.5, g.h / 2 + g.hy * 0.5)) boxHits += 1;
        });
      });
      return cross * 40 + boxHits * 160 + dev;
    }
    let best:{score:number,placed:Placement[]}|null = null;
    const orders = arr.length <= 6 && ents.length<=100 ? permute(arr) : [arr];
    if (arr.length > 6 && arr.length <= 24 && ents.length<=300) {
      for (let i=1;i<arr.length;i++) {
        const variant=arr.slice();
        [variant[i-1],variant[i]]=[variant[i],variant[i-1]];
        orders.push(variant);
      }
    }
    for(const seq of orders){
      const placed = layoutOrder(seq);
      const score = orders.length===1 ? 0 : scoreOrder(placed);
      if (!best || score < best.score) best = { score: score, placed: placed };
    }
    (best ? best.placed : []).forEach(function (p) { relCenter[p.o.rel.id] = { cx: laneX, cy: p.y }; });
  });

  /* 7. Final AABB halo relaxation pass: guarantee 0 overlapping boxes or halos */
  const boxes:Box[] = [];
  ents.forEach(function (e) {
    const p = pos[e.id], b = byId[e.id];
    boxes.push({ kind: 'entity', id: e.id, cx: p.x, cy: p.y, hw: b.w / 2 + b.hx + 14, hh: b.h / 2 + b.hy + 14 });
  });
  model.relationships.forEach(function (rel) {
    const c = relCenter[rel.id] || { cx: centersX[0] || 0, cy: 0 };
    const rm = relMeta[rel.id] || { w: 160, h: 92, hx: 20, hy: 18 };
    boxes.push({ kind: 'relationship', id: rel.id, cx: c.cx, cy: c.cy, hw: rm.w / 2 + rm.hx + 14, hh: rm.h / 2 + rm.hy + 14 });
  });
  // This function is also serialized into the isolated preview worker.
  // Never publish partial results if WASM is unavailable or traps.
  function solve(instance:WebAssembly.Instance){
    try{
      const api=instance.exports as {memory:WebAssembly.Memory,reserve_boxes:(n:number)=>number,solve:()=>void}
      const offset=api.reserve_boxes(boxes.length)
      if(!offset)return false
      const view=()=>new Float64Array(api.memory.buffer,offset,boxes.length*4)
      const input=view()
      for(let i=0;i<boxes.length;i++){
        const b=boxes[i],j=i*4
        input[j]=b.cx;input[j+1]=b.cy;input[j+2]=b.hw;input[j+3]=b.hh
      }
      api.solve()
      const output=view() // memory may grow during sorting
      if(!output.every(Number.isFinite))return false
      for(let i=0;i<boxes.length;i++){
        boxes[i].cx=output[i*4];boxes[i].cy=output[i*4+1]
      }
      return true
    }catch{return false}
  }
  if(!kernel||!solve(kernel))for (let iter = 0; iter < 28; iter += 1) {
    let moved = false;
    // Frozen lower edges are valid until a pair is moved. If a collision
    // moves a later box, the next pass rebuilds the sweep before stopping.
    const sweep=boxes.length>256
    if(sweep)boxes.sort((a,b)=>(a.cy-a.hh)-(b.cy-b.hh))
    const lower=sweep?boxes.map(box=>box.cy-box.hh):null
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const A = boxes[i], B = boxes[j]
        if(lower&&lower[j]>=A.cy+A.hh)break
        const ox = (A.hw + B.hw) - Math.abs(B.cx - A.cx);
        const oy = (A.hh + B.hh) - Math.abs(B.cy - A.cy);
        if (ox > 0 && oy > 0) {
          moved = true;
          if (oy <= ox * 1.6) {
            const dirY = (B.cy >= A.cy ? 1 : -1) * (oy / 2 + 1);
            A.cy -= dirY; B.cy += dirY;
          } else {
            const dirX = (B.cx >= A.cx ? 1 : -1) * (ox / 2 + 1);
            A.cx -= dirX; B.cx += dirX;
          }
        }
      }
    }
    if (!moved) break;
  }
  const boxById:Record<string,Box> = Object.create(null);
  boxes.forEach(function (bx) { boxById[bx.id] = bx; });

  /* 8. Shift whole model to positive coords and write back */
  let minX = Infinity, minY = Infinity;
  boxes.forEach(function (bx) {
    minX = Math.min(minX, bx.cx - bx.hw);
    minY = Math.min(minY, bx.cy - bx.hh);
  });
  const sx = 120 - minX, sy = 120 - minY;
  ents.forEach(function (e) {
    if(locked(e.id))return;
    const bx = boxById[e.id], b = byId[e.id];
    e.x = Math.round(bx.cx + sx - b.w / 2);
    e.y = Math.round(bx.cy + sy - b.h / 2);
  });
  model.relationships.forEach(function (rel) {
    if(locked(rel.id))return;
    const bx = boxById[rel.id], rm = relMeta[rel.id];
    rel.x = Math.round(bx.cx + sx - rm.w / 2);
    rel.y = Math.round(bx.cy + sy - rm.h / 2);
  });

  // Attribute offsets are relative to their original owner centre and follow its new position.
}
