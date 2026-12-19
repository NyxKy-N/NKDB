export {}
type Point={x:number,y:number}
type Shape={w:number,h:number,ntype:string}
function angDiff(a:number, b:number) {
  let d = Math.abs(a - b) % (Math.PI * 2);
  return d > Math.PI ? Math.PI * 2 - d : d;
}
function pickOpenSectorAngles(n:number, blocked:number[]) {
  if (!n) return [];
  const SAMPLES = 48;
  const cands = [];
  for (let s = 0; s < SAMPLES; s += 1) {
    const ang = -Math.PI / 2 + (s * Math.PI * 2) / SAMPLES;
    let minBlock = Math.PI;
    for (let b = 0; b < blocked.length; b += 1) {
      minBlock = Math.min(minBlock, angDiff(ang, blocked[b]));
    }
    // Mild bias for cardinal top/bottom/side positions over corners
    const cardBias = 0.08 * (Math.cos(ang * 2) * Math.cos(ang * 2) - 0.5);
    cands.push({ ang, blockScore:minBlock, bias:cardBias, distance:Math.PI });
  }
  const chosen:number[] = [];
  for (let i = 0; i < n; i += 1) {
    let best = null, bestScore = -1e9;
    for (let j = 0; j < cands.length; j += 1) {
      const c = cands[j];
      if (i) c.distance = Math.min(c.distance,angDiff(c.ang,chosen[i-1]));
      const minSelf=c.distance;
      const blockPenalty = c.blockScore < 0.44 ? -500 * (0.44 - c.blockScore) : Math.min(c.blockScore, 1.05) * 4;
      const arcDist = chosen.length ? minSelf * 10 : 0;
      const score = blockPenalty + arcDist + c.bias;
      if (score > bestScore) { bestScore = score; best = c.ang; }
    }
    chosen.push(best != null ? best : (-Math.PI / 2 + (i * Math.PI * 2) / n));
  }
  // Preserve the greedy order so adding a sibling never changes earlier angles.
  return chosen;
}
export function edgePoint(from:Point, to:Point, shape:Shape) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len;
  let t;
  if (shape.ntype === 'entity') {
    const hw = (shape.w || 160) / 2 + 1;
    const hh = (shape.h || 64) / 2 + 1;
    const cr = Math.min(14, hw * 0.45, hh * 0.45);
    const ax = Math.abs(ux), ay = Math.abs(uy);
    let tb = Math.min(ax > 1e-6 ? hw / ax : Infinity, ay > 1e-6 ? hh / ay : Infinity);
    const px = ax * tb, py = ay * tb;
    const ix = hw - cr, iy = hh - cr;
    if (cr > 1 && px > ix && py > iy) {
      const dot = ax * ix + ay * iy;
      const disc = dot * dot - (ix * ix + iy * iy - cr * cr);
      if (disc >= 0) tb = dot + Math.sqrt(disc);
    }
    t = tb;
  } else if (shape.ntype === 'relationship') {
    t = 1 / (Math.abs(ux) / ((shape.w || 160) * 74 / 160) + Math.abs(uy) / ((shape.h || 92) * 40 / 92));
  } else if (shape.ntype === 'attr') {
    const hw = (shape.w || 18) / 2, hh = (shape.h || 18) / 2;
    t = 1 / (Math.hypot(ux / hw, uy / hh) || 1);
  } else {
    t = 30;
  }
  t = Math.min(t, len);
  return { x: from.x + ux * t, y: from.y + uy * t, ux: ux, uy: uy };
}

// Most owners in a large ER have no incident edges. Their greedy sequence
// is identical, and a shorter sequence is a prefix of every longer one.
let free:number[]=[]
// Adjacent rows in a regular diagram usually have identical blocked directions.
const sectorCache = new Map<string,number[]>()

function angles(n:number,blocked:number[]){
  if(blocked.length){
    if(n>64||blocked.length>16)return pickOpenSectorAngles(n,blocked)
    const key=n+':'+blocked.join(',')
    const cached=sectorCache.get(key)
    if(cached)return cached.slice()
    const result=pickOpenSectorAngles(n,blocked)
    if(sectorCache.size===256)sectorCache.delete(sectorCache.keys().next().value!)
    sectorCache.set(key,result.slice())
    return result
  }
  if(free.length<n)free=pickOpenSectorAngles(Math.max(n,16),[])
  return free
}
const nkGeometry={angles,edgePoint}
export type { nkGeometry }
Object.assign(window,{nkGeometry})
