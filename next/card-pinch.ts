type XY={x:number,y:number}

// Pinching takes ownership from a one-finger drag. Restore the original
// position and release the peer lease before measuring the zoom anchor.
export function bindPinch(canvasEl:HTMLElement,state:{view:XY&{s:number}},maxScale:number,
  interrupt:()=>void,redraw:()=>void,signal:AbortSignal){
  const pts = new Map<number,XY>();
  let active = false, startDist = 0, startS = 1, startVX = 0, startVY = 0;
  let startMid = { x: 0, y: 0 }, swallowUntil = 0;
  function midPoint(r:DOMRect) {
    const list = Array.from(pts.values());
    return { x: (list[0].x + list[1].x) / 2 - r.left, y: (list[0].y + list[1].y) / 2 - r.top };
  }
  function down(e:PointerEvent) {
    if(e.target instanceof Element && e.target.closest('.nk-map'))return;
    if (e.pointerType === 'mouse') return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size !== 2) return;
    interrupt();
    const list = Array.from(pts.values());
    const r = canvasEl.getBoundingClientRect();
    active = true;
    startDist = Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y) || 1;
    startS = state.view.s; startVX = state.view.x; startVY = state.view.y;
    startMid = midPoint(r);
    swallowUntil = Date.now() + 500;
    e.preventDefault(); e.stopPropagation();
  }
  function move(e:PointerEvent) {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!active || pts.size < 2) return;
    const list = Array.from(pts.values());
    const r = canvasEl.getBoundingClientRect();
    const m = midPoint(r);
    const d = Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y) || startDist;
    const ns = Math.max(0.25, Math.min(maxScale, startS * (d / startDist)));
    const wx = (startMid.x - startVX) / startS;
    const wy = (startMid.y - startVY) / startS;
    state.view.s = ns;
    state.view.x = m.x - wx * ns;
    state.view.y = m.y - wy * ns;
    redraw();
    e.preventDefault(); e.stopPropagation();
  }
  function up(e:PointerEvent) {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (active && pts.size < 2) { active = false; swallowUntil = Date.now() + 350; }
  }
  function swallowClick(e:MouseEvent) {
    if (Date.now() < swallowUntil) { e.preventDefault(); e.stopPropagation(); }
  }
  function reset(){
    pts.clear()
    active=false
    swallowUntil=0
  }
  const opts={capture:true,signal}
  canvasEl.addEventListener('pointerdown',down,opts)
  window.addEventListener('pointermove',move,{...opts,passive:false})
  window.addEventListener('pointerup',up,opts)
  window.addEventListener('pointercancel',up,opts)
  canvasEl.addEventListener('click',swallowClick,opts)
  window.addEventListener('blur',reset,{signal})
  window.addEventListener('pagehide',reset,{signal})
  signal.addEventListener('abort',reset,{once:true})
}
