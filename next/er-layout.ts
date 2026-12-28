type Field={name:string,children?:Field[],composite?:boolean,x?:number|null,y?:number|null,ox?:number|null,oy?:number|null}
type Node={id:string,name:string,x:number,y:number,attributes:Field[]}
type EntityNode=Node&{weak?:boolean}
type Participant={entityId:string,entity?:string,min?:number,max?:string}
type Relation=Node&{identifying?:boolean,participants:Participant[]}
type Diagram={entities:EntityNode[],relationships:Relation[],isas:{parentId:string|null,childIds:string[]}[]}
type Point={x:number,y:number}
type Footprint={w:number,h:number,hx:number,hy:number}
type Bucket={rel:Relation,idx:number,ids:string[],lo:number,hi:number}
type Entry=Omit<Bucket,'lo'|'hi'>&{want:number,leftKey:number,h:number}
type Placement={o:Entry,y:number}
type Box={kind:string,id:string,cx:number,cy:number,hw:number,hh:number}
type WeightedEdge={id:string,w:number}

// All calculation is in world coordinates. No editor or DOM reads here.
export function arrange(model:Diagram,geo:Record<string,{w:number,h:number}>,locked:(id:string)=>boolean,width:(name:string)=>number,kernel?:import('./geometry-protocol').Solver){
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
  const byId:Record<string,Footprint&{id:string,entity:EntityNode}> = Object.create(null);
  ents.forEach(function (e) {
    const g = geo[e.id];
    const w = g ? g.w : 180, h = g ? g.h : 64;
    const hl = estimateHalo(e, w, h);
    byId[e.id] = { id: e.id, entity: e, w: w, h: h, hx: hl.hx, hy: hl.hy };
  });
  const relMeta:Record<string,Footprint> = Object.create(null);
  model.relationships.forEach(function (rel) {
    const g = geo[rel.id];
    const w = (g && g.w) || width(rel.name);
    const h = (g && g.h) || 92;
    const hl = estimateHalo(rel, w, h);
    relMeta[rel.id] = { w: w, h: h, hx: hl.hx, hy: hl.hy };
  });

  /* 1. Orthogonal Multi-ISA hierarchy (cycle-safe longest-path depth across all ISA groups) */
  const parentsOf:Record<string,string[]> = Object.create(null);
  const childrenOf:Record<string,string[]> = Object.create(null);
  (model.isas || []).forEach(function (isa) {
    const parent = isa && isa.parentId;
    if (!parent || !byId[parent]) return;
    (isa.childIds || []).forEach(function (cid) {
      if (!byId[cid] || cid === parent) return;
      const plist = parentsOf[cid] || (parentsOf[cid] = []);
      if (plist.indexOf(parent) < 0) plist.push(parent);
      const clist = childrenOf[parent] || (childrenOf[parent] = []);
      if (clist.indexOf(cid) < 0) clist.push(cid);
    });
  });
  // Iterative 3-color DFS computes max depth across multi-parent & orthogonal ISA chains safely even with cycles.
  const color:Record<string,number> = Object.create(null); // 0=unvisited, 1=visiting, 2=done
  const depth:Record<string,number> = Object.create(null);
  for (let ei = 0; ei < ents.length; ei += 1) {
    const startId = ents[ei].id;
    if (color[startId] === 2) continue;
    const stack:{id:string,post:boolean}[] = [{ id: startId, post: false }];
    while (stack.length) {
      const frame = stack.pop()!;
      const cur = frame.id;
      if (frame.post) {
        let best = 0;
        const ps = parentsOf[cur];
        if (ps) {
          for (let i = 0; i < ps.length; i += 1) {
            const p = ps[i];
            if (color[p] === 2) {
              const cand = (depth[p] || 0) + 1;
              if (cand > best) best = cand;
            }
          }
        }
        depth[cur] = best;
        color[cur] = 2;
        continue;
      }
      if (color[cur] === 2 || color[cur] === 1) continue;
      color[cur] = 1;
      stack.push({ id: cur, post: true });
      const ps = parentsOf[cur];
      if (ps) {
        for (let i = ps.length - 1; i >= 0; i -= 1) {
          const p = ps[i];
          if (!color[p]) stack.push({ id: p, post: false });
        }
      }
    }
  }

  /* 2. Weak entity owner detection + weighted adjacency (relationships, ISA, weak-owner) */
  const adj:Record<string,string[]> = Object.create(null);
  const wAdjMap:Record<string,Record<string,number>> = Object.create(null);
  ents.forEach(function (e) { adj[e.id] = []; wAdjMap[e.id] = Object.create(null); });
  function linkRel(a:string,b:string,weight:number) {
    if (!a || !b || a === b || !adj[a] || !adj[b]) return;
    if (adj[a].indexOf(b) < 0) adj[a].push(b);
    if (adj[b].indexOf(a) < 0) adj[b].push(a);
    wAdjMap[a][b] = (wAdjMap[a][b] || 0) + weight;
    wAdjMap[b][a] = (wAdjMap[b][a] || 0) + weight;
  }

  const weakOwnerOf:Record<string,string> = Object.create(null);
  function weakAncestor(candidate:string,weakId:string):boolean {
    const seen = new Set<string>([weakId]);
    let cur:string|undefined = candidate;
    while (cur) {
      if (seen.has(cur)) return true;
      seen.add(cur);
      cur = weakOwnerOf[cur];
    }
    return false;
  }
  // Pass 2a: explicit identifying relationships; Pass 2b: weak-entity max==='1' heuristic.
  for (let mode = 0; mode < 2; mode += 1) {
    model.relationships.forEach(function (rel) {
      const parts = (rel.participants || []).filter(function (p) {
        const id = p && (p.entityId || p.entity);
        return Boolean(id && byId[id]);
      });
      const uniqueIds:string[] = [];
      parts.forEach(function (p) {
        const id = (p.entityId || p.entity)!;
        if (uniqueIds.indexOf(id) < 0) uniqueIds.push(id);
      });
      if (uniqueIds.length < 2) return;
      if (mode === 0 && !rel.identifying) return;
      uniqueIds.forEach(function (wid) {
        if (!byId[wid].entity.weak || weakOwnerOf[wid]) return;
        const weakPart = parts.find(function (p) { return (p.entityId || p.entity) === wid; });
        if (mode === 1 && String(weakPart?.max ?? '') !== '1') return;
        const others = uniqueIds.filter(function (oid) { return oid !== wid && !weakAncestor(oid, wid); });
        if (!others.length) return;
        // Prefer a strong (non-weak) owner; fall back to another entity for chained weak entities.
        const owner = others.find(function (oid) { return !byId[oid].entity.weak; }) || others[0];
        weakOwnerOf[wid] = owner;
      });
    });
  }

  const recursiveByEnt:Record<string,Relation[]> = Object.create(null);
  const recursiveRelSet = new Set<string>();
  model.relationships.forEach(function (rel) {
    const rawParts = rel.participants || [];
    const ids:string[] = [];
    rawParts.forEach(function (p) {
      const id = p && (p.entityId || p.entity);
      if (id && byId[id] && ids.indexOf(id) < 0) ids.push(id);
    });
    if (ids.length === 1 && rawParts.length >= 2) {
      recursiveRelSet.add(rel.id);
      (recursiveByEnt[ids[0]] = recursiveByEnt[ids[0]] || []).push(rel);
      return;
    }
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) linkRel(ids[i], ids[j], 1);
  });
  (model.isas || []).forEach(function (isa) {
    const parent = isa && isa.parentId;
    if (!parent || !byId[parent]) return;
    (isa.childIds || []).forEach(function (cid) { if (byId[cid] && cid !== parent) linkRel(parent, cid, 2.5); });
  });
  Object.keys(weakOwnerOf).forEach(function (wid) {
    linkRel(weakOwnerOf[wid], wid, 4);
  });

  const wAdj:Record<string,WeightedEdge[]> = Object.create(null);
  ents.forEach(function (e) {
    const map = wAdjMap[e.id];
    wAdj[e.id] = Object.keys(map).map(function (nid) { return { id: nid, w: map[nid] }; });
  });

  /* 3. BFS levels: ISA roots seed, enforce multi-ISA strictly rightward + weak-entity owner clustering */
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
  const seeds = ents.filter(function (e) { return !(parentsOf[e.id] && parentsOf[e.id].length); });
  (seeds.length ? seeds : ents.slice(0, 1)).forEach(function (e) { spread(e.id, depth[e.id] || 0); });
  ents.forEach(function (e) { if (level[e.id] == null) spread(e.id, depth[e.id] || 0); });

  const enforceIsaLevels = () => {
    const maxPasses = Math.min(ents.length, 64);
    for (let pass = 0; pass < maxPasses; pass += 1) {
      let changed = false;
      (model.isas || []).forEach(function (isa) {
        const parent = isa && isa.parentId;
        if (!parent || !byId[parent] || level[parent] == null) return;
        (isa.childIds || []).forEach(function (cid) {
          if (cid === parent || !byId[cid]) return;
          // Only enforce acyclic ISA edges (respecting depth order when cycle exists)
          if (depth[cid] <= depth[parent]) return;
          if (level[cid] <= level[parent]) {
            level[cid] = level[parent] + 1;
            changed = true;
          }
        });
      });
      if (!changed) break;
    }
  };
  enforceIsaLevels();

  // Pull weak entities directly into the adjacent column immediately beside their identifying owner.
  const weakIds = Object.keys(weakOwnerOf);
  if (weakIds.length) {
    const maxWeakPasses = Math.min(weakIds.length + 2, 32);
    for (let pass = 0; pass < maxWeakPasses; pass += 1) {
      let changed = false;
      for (let i = 0; i < weakIds.length; i += 1) {
        const wid = weakIds[i];
        const oid = weakOwnerOf[wid];
        if (!oid || level[oid] == null) continue;
        let minIsa = 0;
        const ps = parentsOf[wid];
        if (ps) {
          for (let j = 0; j < ps.length; j += 1) {
            if (depth[wid] > depth[ps[j]] && level[ps[j]] != null) {
              minIsa = Math.max(minIsa, level[ps[j]] + 1);
            }
          }
        }
        const target = Math.max(level[oid] + 1, minIsa);
        if (level[wid] !== target) {
          level[wid] = target;
          changed = true;
        }
      }
      if (!changed) break;
    }
    enforceIsaLevels();
  }

  /* 4. Group into columns + multi-pass weighted barycenter/median ordering with crossing reduction */
  const levels:string[][] = [];
  ents.forEach(function (e) {
    const d = level[e.id] || 0;
    (levels[d] = levels[d] || []).push(e.id);
  });
  for (let d = 0; d < levels.length; d++) if (!levels[d]) levels[d] = [];

  const rankOf:Record<string,number> = Object.create(null);
  function refreshRank(d:number) {
    const ids = levels[d];
    for (let i = 0; i < ids.length; i += 1) rankOf[ids[i]] = i;
  }
  for (let d = 0; d < levels.length; d += 1) refreshRank(d);

  function normRank(id:string):number {
    const d = level[id] || 0;
    const len = levels[d] ? levels[d].length : 1;
    return ((rankOf[id] || 0) + 0.5) / Math.max(1, len);
  }

  function barycenterKey(id:string,d:number,forward:boolean):number {
    const edges = wAdj[id] || [];
    const active: { pos: number, w: number }[] = [];
    const fallback: { pos: number, w: number }[] = [];
    for (let i = 0; i < edges.length; i += 1) {
      const e = edges[i];
      const nd = level[e.id];
      if (nd === d) continue;
      const item = { pos: normRank(e.id), w: e.w };
      fallback.push(item);
      if ((forward && nd < d) || (!forward && nd > d)) active.push(item);
    }
    const list = active.length ? active : fallback;
    if (!list.length) return normRank(id);
    let wSum = 0, pSum = 0;
    for (let i = 0; i < list.length; i += 1) {
      wSum += list[i].w;
      pSum += list[i].pos * list[i].w;
    }
    const mean = pSum / wSum;
    if (list.length <= 2) return mean;
    // Weighted median stabilizes high-degree hubs against extreme outliers.
    list.sort(function (a, b) { return a.pos - b.pos; });
    const half = wSum / 2;
    let acc = 0, med = mean;
    for (let i = 0; i < list.length; i += 1) {
      acc += list[i].w;
      if (acc >= half) { med = list[i].pos; break; }
    }
    return mean * 0.75 + med * 0.25;
  }

  const sweepCount = ents.length <= 400 ? 8 : 4;
  for (let sweep = 0; sweep < sweepCount; sweep += 1) {
    const forward = sweep % 2 === 0;
    const start = forward ? 0 : levels.length - 1;
    const end = forward ? levels.length : -1;
    const step = forward ? 1 : -1;
    for (let d = start; d !== end; d += step) {
      const ids = levels[d];
      if (ids.length <= 1) continue;
      const lockedSlots:number[] = [];
      const unlocked:string[] = [];
      for (let i = 0; i < ids.length; i += 1) {
        if (locked(ids[i])) lockedSlots.push(i);
        else unlocked.push(ids[i]);
      }
      if (unlocked.length <= 1) continue;
      const score:Record<string,number> = Object.create(null);
      for (let i = 0; i < unlocked.length; i += 1) {
        const uid = unlocked[i];
        score[uid] = barycenterKey(uid, d, forward);
      }
      unlocked.sort(function (a, b) {
        const diff = score[a] - score[b];
        if (Math.abs(diff) > 1e-9) return diff;
        return rankOf[a] - rankOf[b];
      });
      if (!lockedSlots.length) {
        levels[d] = unlocked;
      } else {
        const lockedSet = new Set(lockedSlots);
        let ui = 0;
        for (let i = 0; i < ids.length; i += 1) {
          if (!lockedSet.has(i)) ids[i] = unlocked[ui++];
        }
      }
      refreshRank(d);
    }
  }

  // Adjacent transpose crossing-reduction pass for small/medium graphs
  if (ents.length <= 400) {
    function pairCrossings(u:string,v:string,d:number):number {
      let c = 0;
      const eu = wAdj[u] || [];
      const ev = wAdj[v] || [];
      for (let i = 0; i < eu.length; i += 1) {
        const du = level[eu[i].id];
        if (du === d) continue;
        const ru = rankOf[eu[i].id];
        for (let j = 0; j < ev.length; j += 1) {
          if (level[ev[j].id] !== du) continue;
          if (ru > rankOf[ev[j].id]) c += eu[i].w * ev[j].w;
        }
      }
      return c;
    }
    for (let pass = 0; pass < 2; pass += 1) {
      let swapped = false;
      for (let d = 0; d < levels.length; d += 1) {
        const ids = levels[d];
        if (ids.length < 2 || ids.length > 24) continue;
        for (let i = 0; i < ids.length - 1; i += 1) {
          const u = ids[i], v = ids[i + 1];
          if (locked(u) || locked(v)) continue;
          if (pairCrossings(v, u, d) + 1e-9 < pairCrossings(u, v, d)) {
            ids[i] = v;
            ids[i + 1] = u;
            rankOf[v] = i;
            rankOf[u] = i + 1;
            swapped = true;
          }
        }
      }
      if (!swapped) break;
    }
  }

  /* 5. Dynamic column & row coordinates respecting true node+attribute halos and recursive headroom */
  const recExtraTop:Record<string,number> = Object.create(null);
  ents.forEach(function (e) {
    const recs = recursiveByEnt[e.id];
    if (!recs || !recs.length) return;
    let totalTop = 0;
    for (let i = 0; i < recs.length; i += 1) {
      const rm = relMeta[recs[i].id] || { w: 160, h: 92, hx: 20, hy: 18 };
      totalTop += rm.h + rm.hy * 2 + 36;
    }
    recExtraTop[e.id] = totalTop;
  });

  const colFootW = levels.map(function (ids) {
    let maxW = 200;
    for (let i = 0; i < ids.length; i += 1) {
      const id = ids[i];
      maxW = Math.max(maxW, byId[id].w + byId[id].hx * 2);
      const recs = recursiveByEnt[id];
      if (recs) {
        for (let r = 0; r < recs.length; r += 1) {
          const rm = relMeta[recs[r].id];
          if (rm) maxW = Math.max(maxW, rm.w + rm.hx * 2);
        }
      }
    }
    return maxW;
  });
  const buckets:Record<string,Bucket[]> = Object.create(null);
  model.relationships.forEach(function (rel, idx) {
    if (recursiveRelSet.has(rel.id)) return;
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
    const isaOut = (model.isas || []).some(function (isa) { return isa && isa.parentId!=null&&level[isa.parentId] === d; });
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
    const heights = ids.map(function (id) { return byId[id].h + byId[id].hy * 2 + (recExtraTop[id] || 0); });
    const total = heights.reduce(function (s, h) { return s + h; }, 0) + Math.max(0, ids.length - 1) * ROW_GAP;
    let yCursor = -total / 2;
    ids.forEach(function (id, idx) {
      const topPad = recExtraTop[id] || 0;
      const bodyFull = byId[id].h + byId[id].hy * 2;
      pos[id] = { x: centersX[d], y: yCursor + topPad + bodyFull / 2 };
      yCursor += heights[idx] + ROW_GAP;
    });
  });

  /* 6. Position relationship diamonds: recursive anchored above owner entity, others in gutter lanes */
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
  // Anchor recursive relationships directly above their entity with collision-free halo clearance.
  Object.keys(recursiveByEnt).forEach(function (eid) {
    const recs = recursiveByEnt[eid];
    const ep = pos[eid], eb = byId[eid];
    if (!ep || !eb) return;
    let topEdge = ep.y - (eb.h / 2 + eb.hy + 14);
    for (let i = 0; i < recs.length; i += 1) {
      const rel = recs[i];
      const rm = relMeta[rel.id] || { w: 160, h: 92, hx: 20, hy: 18 };
      const halfH = rm.h / 2 + rm.hy + 14;
      const cy = topEdge - 8 - halfH;
      relCenter[rel.id] = { cx: ep.x, cy: cy };
      topEdge = cy - halfH;
    }
  });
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
  if(typeof kernel==='function'){
    const result=kernel(boxes.map(b=>[b.cx,b.cy,b.hw,b.hh]))
    boxes.forEach((box,i)=>{box.cx=result[i][0];box.cy=result[i][1]})
  }else if(!kernel||!solve(kernel))for (let iter = 0; iter < 28; iter += 1) {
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
