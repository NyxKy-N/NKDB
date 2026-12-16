/* Each instance belongs to one editor. Camera and preferences stay local. */
window.nkMap = function (canvas, world, state, applyView, fit, kind, enabled = () => true) {
  const t = WS.t, small = matchMedia('(max-width:640px)').matches;
  const key = 'map:'+kind+(small?':compact':':wide');
  const prefs = {size:1,corner:3,collapsed:small,opacity:95,...WS.json(key,{})};
  const box = document.createElement('aside');
  box.className='nk-map'; box.hidden=true; box.dataset.i18nSkip='';
  const title=t('Minimap','Minimappa','小地图');
  box.setAttribute('aria-label',title);
  const bar=document.createElement('div'), map=document.createElement('canvas');
  bar.className='nk-map-head';
  map.tabIndex=0;
  map.setAttribute('aria-label',title+' · '+t('Arrows to pan, + or − to zoom, Home to fit','Frecce per spostare, + o − per zoom, Home per adattare','方向键平移，加减缩放，Home 适应全图'));
  box.append(bar,map); canvas.append(box);
  let frame=0, transform, drag, nodes=[], paths=[], dirty=true;
  const schedule=()=>{if(!frame) frame=requestAnimationFrame(draw)};
  function configure(){
    box.dataset.corner=prefs.corner;
    box.style.setProperty('--map-width',[144,212,296][prefs.size]+'px');
    box.style.setProperty('--map-opacity',prefs.opacity/100);
    map.hidden=prefs.collapsed;
    fold.setAttribute('aria-expanded',String(!prefs.collapsed));
    for(const child of bar.children) if(child!==fold) child.hidden=prefs.collapsed;
    schedule();
  }
  function button(label,text,fn){
    const b=document.createElement('button');
    b.type='button'; b.title=label;b.setAttribute('aria-label',label);b.textContent=text;
    b.onclick=()=>{fn();configure();WS.set(key,prefs)};
    bar.append(b);return b;
  }
  const fold=button(title,title,()=>prefs.collapsed=!prefs.collapsed);
  button(t('Size','Dimensione','大小'),'⤢',()=>prefs.size=(prefs.size+1)%3);
  button(t('Corner','Angolo','位置'),'◩',()=>prefs.corner=(prefs.corner+1)%4);
  button(t('Opacity','Opacità','透明度'),'◐',()=>prefs.opacity=prefs.opacity===95?65:prefs.opacity===65?40:95);
  for(const name of ['pointerdown','pointermove','pointerup','mousedown','touchstart','click','dblclick','keydown','wheel'])
    box.addEventListener(name,e=>e.stopPropagation());
  function scan(){
    const base=world.getBoundingClientRect(),s=state.view.s;
    nodes=[];
    for(const el of world.querySelectorAll('.er-node,.noer-node,.ra-node,[data-attr-node],.ws-note,.er-attr')){
      const r=el.getBoundingClientRect();
      if(!r.width||!r.height)continue;
      nodes.push({x:(r.left-base.left)/s,y:(r.top-base.top)/s,w:r.width/s,h:r.height/s,
        selected:el.matches('.selected,.ws-selected,.is-selected'),minor:el.matches('[data-attr-node],.er-attr'),locked:el.classList.contains('ws-locked')});
    }
    paths=[];
    for(const path of world.querySelectorAll('svg path[d],svg line')){
      if(path.closest('defs,button,[data-node],.noer-node'))continue;
      const m=path.getScreenCTM();if(!m)continue;
      const p=new Path2D();
      if(path.localName==='line'){p.moveTo(path.x1.baseVal.value,path.y1.baseVal.value);p.lineTo(path.x2.baseVal.value,path.y2.baseVal.value)}
      else p.addPath(new Path2D(path.getAttribute('d')));
      const q=new Path2D();
      q.addPath(p,{a:m.a/s,b:m.b/s,c:m.c/s,d:m.d/s,e:(m.e-base.left)/s,f:(m.f-base.top)/s});
      paths.push(q);
    }
    dirty=false;
  }
  function draw(){
    frame=0;
    if(!canvas.isConnected)return;
    if(!enabled()){box.hidden=true;return}
    if(dirty)scan();
    box.hidden=!nodes.length;
    if(box.hidden||prefs.collapsed)return;
    const w=map.clientWidth,h=map.clientHeight,d=devicePixelRatio||1;
    if(!w||!h)return;
    if(map.width!==Math.round(w*d)||map.height!==Math.round(h*d)){map.width=Math.round(w*d);map.height=Math.round(h*d)}
    const v=state.view,view={x:-v.x/v.s,y:-v.y/v.s,w:canvas.clientWidth/v.s,h:canvas.clientHeight/v.s};
    let x=view.x,y=view.y,r=x+view.w,b=y+view.h;
    for(const n of nodes){x=Math.min(x,n.x);y=Math.min(y,n.y);r=Math.max(r,n.x+n.w);b=Math.max(b,n.y+n.h)}
    const k=Math.min((w-14)/(r-x),(h-14)/(b-y));
    if(!drag)transform={k,x:w/2-(x+r)*k/2,y:h/2-(y+b)*k/2,view};
    const a=transform,ctx=map.getContext('2d'),css=getComputedStyle(box),color=n=>css.getPropertyValue('--'+n).trim();
    ctx.setTransform(d,0,0,d,0,0);ctx.clearRect(0,0,w,h);
    ctx.translate(a.x,a.y);ctx.scale(a.k,a.k);
    ctx.strokeStyle=color('muted')||color('ink');ctx.lineWidth=1/a.k;ctx.globalAlpha=.6;
    for(const p of paths)ctx.stroke(p);
    for(const n of nodes){
      ctx.globalAlpha=n.minor?.48:1;
      ctx.fillStyle=color(n.selected?'ink':'accent');
      ctx.fillRect(n.x,n.y,Math.max(2/a.k,n.w),Math.max(2/a.k,n.h));
      if(n.locked)ctx.strokeRect(n.x,n.y,n.w,n.h);
    }
    ctx.globalAlpha=.12;ctx.fillStyle=color('accent');ctx.fillRect(view.x,view.y,view.w,view.h);
    ctx.globalAlpha=1;ctx.strokeStyle=color('accent');ctx.lineWidth=1.6/a.k;ctx.strokeRect(view.x,view.y,view.w,view.h);
  }
  function point(e){
    const r=map.getBoundingClientRect(),a=transform;
    return {x:(e.clientX-r.left-a.x)/a.k,y:(e.clientY-r.top-a.y)/a.k};
  }
  function center(x,y){
    const v=state.view;
    v.x=canvas.clientWidth/2-x*v.s;v.y=canvas.clientHeight/2-y*v.s;
    applyView();schedule();
  }
  function zoom(x,y,ratio){
    const v=state.view,s=Math.max(.2,Math.min(2.2,v.s*ratio));
    v.x+=x*(v.s-s);v.y+=y*(v.s-s);v.s=s;applyView();schedule();
  }
  map.onpointerdown=e=>{
    if(!transform||drag||e.button!==0)return;
    const p=point(e),v=transform.view,inView=p.x>=v.x&&p.x<=v.x+v.w&&p.y>=v.y&&p.y<=v.y+v.h;
    drag={id:e.pointerId,x:inView?v.x+v.w/2-p.x:0,y:inView?v.y+v.h/2-p.y:0};
    map.setPointerCapture(e.pointerId);
    if(!inView)center(p.x,p.y);
  };
  map.onpointermove=e=>{if(drag?.id===e.pointerId){const p=point(e);center(p.x+drag.x,p.y+drag.y)}};
  map.onlostpointercapture=map.onpointercancel=map.onpointerup=e=>{if(drag?.id===e.pointerId){drag=null;schedule()}};
  map.ondblclick=e=>{
    const p=point(e),n=nodes.find(n=>p.x>=n.x&&p.x<=n.x+n.w&&p.y>=n.y&&p.y<=n.y+n.h);
    if(n)center(n.x+n.w/2,n.y+n.h/2);else fit();
  };
  map.onwheel=e=>{e.preventDefault();const p=point(e);zoom(p.x,p.y,Math.exp(-Math.max(-120,Math.min(120,e.deltaY))*.002))};
  map.onkeydown=e=>{
    const v=state.view,delta={ArrowLeft:[50,0],ArrowRight:[-50,0],ArrowUp:[0,50],ArrowDown:[0,-50]}[e.key];
    if(delta){v.x+=delta[0];v.y+=delta[1];applyView()}
    else if(e.key==='Home')fit();
    else if(['+','=','-'].includes(e.key))zoom((canvas.clientWidth/2-v.x)/v.s,(canvas.clientHeight/2-v.y)/v.s,e.key==='-'?.85:1.18);
    else return;
    e.preventDefault();schedule();
  };
  const observer=new MutationObserver(records=>{if(records.some(r=>r.target!==world||r.type==='childList'))dirty=true;schedule()});
  observer.observe(world,{subtree:true,childList:true,attributes:true,attributeFilter:['class','style','d','transform']});
  const resize=new ResizeObserver(()=>{dirty=true;schedule()});
  resize.observe(canvas);resize.observe(map);
  // The router caches editors, so a detached canvas can return on the next visit.
  const theme=new MutationObserver(schedule);
  const lifecycle=new MutationObserver(()=>{
    if(canvas.isConnected){
      theme.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','class','data-accent']});
      resize.observe(canvas);resize.observe(map);dirty=true;schedule();
    }else{
      theme.disconnect();resize.disconnect();cancelAnimationFrame(frame);frame=0;drag=null;
    }
  });
  lifecycle.observe(document.getElementById('view'),{childList:true});
  theme.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','class','data-accent']});
  configure();
  return schedule;
};
