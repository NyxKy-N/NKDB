import {scrollEdges} from './scroll-edges'
import {allows,effect} from './surface-effect'
import {flick,resisted,springOpen,springClose,depth} from './container-motion'
import type {Translate} from './projects'
import {mount as dock,slideDock} from './docking'
declare const DDB:{keys?:{panels?:string,lbw?:string}}
declare const WS:{t:Translate}
type Side='left'|'right'
type Visibility={left:boolean,right:boolean}
type Desktop=Visibility & {leftWidth:number,rightWidth:number}
type State={desktop:Desktop,mobile:Visibility,storageKey:string,handles:(()=>void)[]}
const sides:Side[]=['left','right']
const cache:Record<string,HTMLElement>={}
  const PANEL_KEY = DDB.keys?.panels || 'designerdb:v1:panels';
  const compactLayout = () => window.innerWidth <= 1024;
  const panelState = new WeakMap<HTMLElement,State>();
  function readPanels(body:HTMLElement) {
    const state=panelState.get(body)!;
    return compactLayout() ? state.mobile : state.desktop;
  }
  function initPanels(body:HTMLElement,key:string){
    const storageKey=PANEL_KEY+':'+key;
    const desktop:Desktop={left:false,right:false,leftWidth:0,rightWidth:0};
    try {
      const raw=JSON.parse(localStorage.getItem(storageKey)||localStorage.getItem(PANEL_KEY)||'{}');
      desktop.left=raw?.left===true;
      desktop.right=raw?.right===true;
      desktop.leftWidth=Number(raw?.leftWidth??localStorage.getItem(DDB.keys?.lbw||'designerdb:v1:lbw'))||0;
      desktop.rightWidth=Number(raw?.rightWidth)||0;
    } catch {}
    panelState.set(body,{storageKey,desktop,mobile:{left:true,right:true},handles:[]});
  }
  function writePanels(body:HTMLElement) {
    if(compactLayout())return;
    const {storageKey,desktop}=panelState.get(body)!;
    try { localStorage.setItem(storageKey,JSON.stringify(desktop)); } catch {}
  }
  function applyPanels(body:HTMLElement, p=readPanels(body)) {
    for(const side of sides){
      const left=side==='left', hidden=!!p[side];
      body.classList.toggle(left?'lb-collapsed':'rb-collapsed',hidden);
      const panel=body.querySelector<HTMLElement>(left?'.tool-left,.tr-src':'.tool-right');
      if(panel){
        const leaving=hidden&&!panel.inert&&!compactLayout()&&body.classList.contains('nk-slide')
        panel.inert=hidden&&(!compactLayout()||!panel.matches('.tr-src'))
        if(leaving)effect(panel,'page',[{opacity:1},{opacity:0}],120,springClose)
      }
      const button=body.querySelector<HTMLElement>('.side-toggle[data-side="'+side+'"]');
      if(!button)continue;
      const label=left
        ? (hidden?WS.t('Show tools','Mostra strumenti','展开工具栏'):WS.t('Close tools','Chiudi strumenti','关闭工具栏'))
        : (hidden?WS.t('Show details','Mostra dettagli','展开详情栏'):WS.t('Close details','Chiudi dettagli','关闭详情栏'));
      const short=left?WS.t('Tools','Strumenti','工具'):WS.t('Details','Dettagli','详情');
      const caption=button.querySelector<HTMLElement>('.side-caption')!;
      const text=hidden?short:WS.t('Close','Chiudi','关闭');
      if(caption.textContent!==text){
        const changed=!!caption.textContent
        caption.textContent=text
        if(changed)effect(caption,'page',[{opacity:.35,translate:'0 3px'},{opacity:1,translate:'0 0'}],130,springOpen)
      }
      button.setAttribute('aria-expanded',String(!hidden));
      button.setAttribute('aria-label',label);
      button.title=label;
    }
    for(const update of panelState.get(body)!.handles)update();
  }
  function wrapAccordions(box:HTMLElement) {
    const left = box.querySelector<HTMLElement>('.tool-left');
    if (!left || left.dataset.accordion === '1') return;
    left.dataset.accordion = '1';
    const bodies = left.querySelectorAll<HTMLElement>('.panel-body');
    bodies.forEach(function (panel) {
      if (panel.closest('.m-acc')) return;
      const title = panel.querySelector('.panel-title');
      const label = title ? (title.firstChild?.textContent?.trim() || title.textContent?.trim() || '') : '选项';
      const acc = document.createElement('div');
            acc.className = 'm-acc';
            const head = document.createElement('button');
            head.type = 'button';
            head.className = 'm-acc-head';
            head.setAttribute('aria-expanded', 'false');
            const labelSpan = document.createElement('span');
            labelSpan.textContent = label;
            const chevron = document.createElement('i');
            head.appendChild(labelSpan);
            head.appendChild(chevron);
            // Keep the live count node (including its original id) in the visible heading.
            if(title){
              const hint=title.querySelector<HTMLElement>(':scope > .hint')
              let compact:boolean|undefined
              const heading=()=>{
                const small=compactLayout()
                if(small===compact)return
                compact=small
                title.toggleAttribute('data-folded-title',small)
                if(hint){
                  if(small)head.insertBefore(hint,chevron)
                  else title.append(hint)
                }
              }
              const body=panel.closest<HTMLElement>('.tool-body')
              if(body&&panelState.has(body)){
                panelState.get(body)!.handles.push(heading)
                heading()
              }
            }
            const wrapBody = document.createElement('div');
            wrapBody.className = 'm-acc-body';
            wrapBody.inert = compactLayout();
            const inner = document.createElement('div');
            Array.from(panel.childNodes).forEach(function (n) {
              if (n === title) return;
              inner.appendChild(n);
            });
            wrapBody.appendChild(inner);
            acc.appendChild(head);
            acc.appendChild(wrapBody);
            const open0 = window.innerWidth > 1024;
            acc.classList.toggle('open', open0);
            head.setAttribute('aria-expanded', open0 ? 'true' : 'false');
            head.addEventListener('click', function () {
              const next = !acc.classList.contains('open');
              const h=wrapBody.getBoundingClientRect().height
              const angle=getComputedStyle(chevron).transform
              acc.classList.toggle('open', next);
              const duration=next?220:155,curve=next?springOpen:springClose
              effect(wrapBody,'layout',[{height:h+'px',opacity:getComputedStyle(wrapBody).opacity,gridTemplateRows:'1fr'},
                {height:(next?inner.scrollHeight:0)+'px',opacity:next?1:0,gridTemplateRows:'1fr'}],duration,curve)
              effect(chevron,'layout',[{transform:angle},{transform:next?'rotate(90deg)':'rotate(0deg)'}],duration,curve)
              wrapBody.inert = !next;
              head.setAttribute('aria-expanded', next ? 'true' : 'false');
            });
            panel.appendChild(acc);
    });
  }

  // The ER and document actions are already on a scrollable toolbar.
  // Only algebra needs shortcuts while its operator drawer is closed.
  function buildQuickBar(body:HTMLElement,canvas:HTMLElement) {
    const picks=Array.from(body.querySelectorAll<HTMLElement>('.ra-ops [data-act="add-op"]')).slice(0,4)
    if (!picks.length) return;
    const quick = document.createElement('div');
    quick.className = 'm-quick';
    quick.setAttribute('role', 'toolbar');
    quick.setAttribute('aria-label', WS.t('Quick actions','Azioni rapide','快捷操作'));
    picks.forEach(function (src) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn--sm ' + (src.classList.contains('btn--primary') ? 'btn--primary' : '');
      btn.dataset.quickOp=src.dataset.kind
      btn.textContent = src.textContent?.trim()||'';
      btn.addEventListener('click', function () { src.click(); });
      quick.appendChild(btn);
    });
    canvas.appendChild(quick);
    scrollEdges(quick)
    panelState.get(body)!.handles.push(()=>{
      if(readPanels(body).left&&readPanels(body).right)quick.style.removeProperty('display')
      else quick.style.setProperty('display','none','important')
    })
  }

  function setupSideResize(body:HTMLElement,side:Side,split=false){
    const left=side==='left';
    const direction=()=>left!==body.classList.contains('nk-swapped')?1:-1;
    const panel=body.querySelector<HTMLElement>(split?'.tr-src':'.tool-'+side);
    if(!panel)return;
    const {desktop,handles}=panelState.get(body)!;
    const field=left?'leftWidth':'rightWidth',variable=split?'--tr-split':left?'--lbw':'--rbw';
    const grip=document.createElement('div');
    grip.dataset.i18nSkip='';
    grip.className='panel-divider divider-'+side;
    grip.tabIndex=0;
    grip.setAttribute('role','separator');
    grip.setAttribute('aria-orientation','vertical');
    body.appendChild(grip);
    const min=split?300:left?224:280;
    const max=()=>split?Math.max(min,body.clientWidth-390):Math.min(left?480:560,Math.max(min,Math.floor(window.innerWidth*.35)));
    const clamp=(n:number)=>Math.max(min,Math.min(max(),Math.round(n)));
    const defaults=()=>split?Math.min(390,Math.max(300,Math.round(body.clientWidth*.28))):left?224:356;
    let drag:{x:number,id:number,width:number}|null=null;
    function draw(width:number){
      const size=clamp(width);
      body.style.setProperty(variable,size+'px');
      grip.setAttribute('aria-valuenow',String(size));
    }
    function sync(){
      const compact=compactLayout();
      if(compact&&drag)end(null,false);
      grip.hidden=compact||desktop[side];
      if(compact){body.style.removeProperty(variable);return}
      // The zero track belongs to the dock. Preserve the expanded width so
      // a layout read while reopening cannot briefly invalidate the grid.
      if(grip.hidden)return
      const title=split?WS.t('Source width','Larghezza sorgente','来源宽度'):left?
        WS.t('Tools width','Larghezza strumenti','工具栏宽度'):WS.t('Details width','Larghezza dettagli','详情栏宽度');
      grip.setAttribute('aria-label',title);
      grip.title=title+' · '+WS.t('Drag or use arrows. Double-click to reset.','Trascina o usa le frecce. Doppio clic per ripristinare.','拖动或按方向键调整，双击重置。');
      grip.setAttribute('aria-valuemin',String(min));
      grip.setAttribute('aria-valuemax',String(max()));
      if(!drag)draw(desktop[field]||defaults());
    }
    handles.push(sync);
    function save(width:number|null){
      desktop[field]=width===null?0:clamp(width);
      writePanels(body);
      sync();
      window.dispatchEvent(new Event('resize'));
    }
    function end(e:PointerEvent|null,commit:boolean){
      if(!drag||(e&&drag.id!==e.pointerId))return;
      const {id}=drag;drag=null;
      body.classList.remove('lb-resizing');
      if(grip.hasPointerCapture(id))grip.releasePointerCapture(id);
      if(commit&&!compactLayout())save(Number(grip.getAttribute('aria-valuenow')));
      else sync();
    }
    grip.addEventListener('pointerdown',e=>{
      if(drag||e.button!==0||compactLayout())return;
      grip.setPointerCapture(e.pointerId);
      drag={x:e.clientX,id:e.pointerId,width:Number(grip.getAttribute('aria-valuenow'))};
      body.classList.add('lb-resizing');
      e.preventDefault();
    });
    grip.addEventListener('pointermove',e=>{
      if(drag&&e.pointerId===drag.id)draw(drag.width+direction()*(e.clientX-drag.x));
    });
    grip.addEventListener('pointerup',e=>end(e,true));
    for(const name of ['pointercancel','lostpointercapture'] as const)grip.addEventListener(name,e=>end(e,false));
    grip.addEventListener('dblclick',()=>save(null));
    grip.addEventListener('keydown',e=>{
      if(!['ArrowLeft','ArrowRight','Home','End','Enter'].includes(e.key))return;
      e.preventDefault();e.stopPropagation();
      if(e.key==='Enter')save(null);
      else if(e.key==='Home')save(min);
      else if(e.key==='End')save(max());
      else save(Number(grip.getAttribute('aria-valuenow'))+direction()*(e.key==='ArrowRight'?1:-1)*(e.shiftKey?32:8));
    });
  }

  /* 手机底部抽屉：横条手柄（向上拉展开，向下拉关闭） */
  function setupSheetGrips(body:HTMLElement) {
    sides.forEach(function (side) {
      const panel = body.querySelector<HTMLElement>('.tool-' + side);
      if (!panel || panel.querySelector('.sheet-grip')) return;
      const grip = document.createElement('div');
      grip.className = 'sheet-grip';
      grip.setAttribute('role', 'button');
      grip.setAttribute('tabindex', '0');
      grip.setAttribute('aria-label', WS.t('Drag down to close','Trascina in basso per chiudere','向下拖动收起面板'));
      grip.append(document.createElement('i'));
      panel.insertBefore(grip, panel.firstChild);

      function commit(open:boolean) {
        if (!open) body.classList.remove('sheet-expanded');
        const p = readPanels(body);
        p[side] = !open;
        if (window.innerWidth <= 1024 && open) {
          p[side === 'left' ? 'right' : 'left'] = true;
        }
        writePanels(body);
        applyPanels(body, p);
        window.dispatchEvent(new Event('resize'));
      }

      const velocity=flick()
      let layer:AbortController|undefined,paint:ReturnType<typeof depth>|undefined
      let settling:Animation|undefined
      let pointer:number|undefined
      const resetGesture=()=>{
        settling?.cancel();settling=undefined
        pointer=undefined
        panel.style.transform=''
        body.classList.remove('sheet-dragging')
        grip.classList.remove('is-dragging')
      }
      const sync=()=>{
        if(!panel.isConnected||innerWidth>900||readPanels(body)[side]){
          resetGesture()
          paint?.close()
          layer?.abort();layer=undefined;paint=undefined
        }else{
          // The fixed sheet can extend under the toolbar on short landscape screens.
          const top=Math.max(0,Math.ceil(body.getBoundingClientRect().top))
          panel.style.setProperty('--nk-sheet-top',top+'px')
          if(!layer){
            layer=new AbortController()
            layer.signal.addEventListener('abort',resetGesture,{once:true})
            paint=depth(panel,layer.signal,900)
          }
        }
      }
      panelState.get(body)!.handles.push(sync)
      window.nkMotion?.signal()?.addEventListener('abort',()=>{layer?.abort();layer=undefined;paint=undefined},{once:true})
      const snap=(full:boolean)=>{
        const before=panel.getBoundingClientRect().top
        settling?.cancel();settling=undefined
        panel.style.transform=''
        body.classList.toggle('sheet-expanded',full)
        paint?.()
        const dy=before-panel.getBoundingClientRect().top,m=window.nkMotion
        if(m&&allows('shared')&&allows('layout')&&dy)settling=m.track(panel.animate([{translate:'0 '+dy+'px'},{translate:'0 0'}],{duration:m.ms(300),easing:springOpen}))
      }
      let startY = 0;
      let lift = 0;
      let dy = 0;
      let offset = 0;
      grip.addEventListener('pointerdown', function (e) {
        if (pointer!==undefined||e.button!==0||!e.isPrimary) return
        pointer=e.pointerId
        const visual=panel.getBoundingClientRect().top
        settling?.cancel();settling=undefined
        panel.style.transform=''
        const rest=panel.getBoundingClientRect().top
        offset=visual-rest
        if(offset)panel.style.setProperty('transform','translateY('+offset+'px)','important')
        paint?.(offset)
        lift=Math.max(0,Math.min(innerHeight*.36,rest-body.getBoundingClientRect().top))
        velocity.reset(e);startY = e.clientY;
        dy = 0;
        grip.classList.add('is-dragging');
        try { grip.setPointerCapture(e.pointerId); } catch (err) {}
        e.preventDefault();
      });
      grip.addEventListener('pointermove', function (e) {
        if (e.pointerId!==pointer) return
        dy=e.clientY-startY
        velocity.sample(e)
        if(!allows('shared'))return
        body.classList.add('sheet-dragging')
        const amount=body.classList.contains('sheet-expanded')?resisted(dy+offset):Math.max(-lift,dy+offset)
        panel!.style.setProperty('transform','translateY('+amount+'px)','important')
        paint?.(amount)
      })
      function end(e:PointerEvent){
        if(e.pointerId!==pointer)return
        pointer=undefined
        body.classList.remove('sheet-dragging')
        grip.classList.remove('is-dragging')
        const full=body.classList.contains('sheet-expanded')
        if(e.type==='pointerup'&&velocity.close(e,dy)&&(!full||dy>innerHeight*.4)){
          const node=panel!,m=window.nkMotion
          if(!m||!allows('shared')||!allows('layout')){commit(false);return}
          const remaining=Math.max(0,innerHeight-node.getBoundingClientRect().top+4)
          const duration=Math.max(115,Math.min(210,remaining/Math.max(.7,velocity.speed())))
          paint?.close(duration)
          const exit=settling=m.track(node.animate([{translate:'0 0'},{translate:'0 '+remaining+'px'}],
            {duration:m.ms(duration),easing:springClose,fill:'forwards'}))
          const finish=()=>{
            if(settling!==exit)return
            settling=undefined
            commit(false)
            exit.cancel()
          }
          exit.finished.then(finish,finish)
        }else snap(e.type!=='pointerup'?full:dy< -28?true:dy>28?false:full)
      }
      for(const event of ['pointerup','pointercancel','lostpointercapture'] as const)grip.addEventListener(event,end)
      grip.addEventListener('keydown',e=>{
        if(!['ArrowUp','ArrowDown','Enter',' ','Escape'].includes(e.key))return
        e.preventDefault()
        if(pointer!==undefined)return
        if(e.key==='ArrowUp'||e.key==='ArrowDown')snap(e.key==='ArrowUp')
        else{
          commit(false)
          body.querySelector<HTMLElement>('.side-toggle[data-side="'+side+'"]')?.focus({preventScroll:true})
        }
      })
    });
  }

  function decorateTool(box:HTMLElement,key:string) {
    cache[key]=box;
    const split=box.querySelector<HTMLElement>('.tr-body');
    if(split&&!panelState.has(split)){
      initPanels(split,key);
      setupSideResize(split,'left',true);
      const state=panelState.get(split)!;
      dock(split,state,()=>{writePanels(split);applyPanels(split)});
      applyPanels(split);
    }
    const body = box.querySelector<HTMLElement>('.tool-body');
    const canvas = box.querySelector<HTMLElement>('.tool-canvas');
    if (!body || !canvas || canvas.querySelector('.side-toggles')) return;
    const wrap = document.createElement('div');
    wrap.dataset.i18nSkip='';
    wrap.className = 'side-toggles';
    for(const side of sides){
      const button=document.createElement('button')
      button.type='button'
      button.className='side-toggle st-'+side
      button.dataset.side=side
      const panel=body.querySelector<HTMLElement>('.tool-'+side)
      if(!panel)continue
      if(!panel.id)panel.id='nk-panel-'+key+'-'+side
      button.setAttribute('aria-controls',panel.id)
      const icon=document.createElement('span')
      icon.className='side-glyph'
      icon.setAttribute('aria-hidden','true')
      const caption=document.createElement('span')
      caption.className='side-caption'
      button.append(icon,caption)
      wrap.append(button)
    }
    canvas.appendChild(wrap);
    initPanels(body,key);
    wrapAccordions(box);
    if(key==='ra')buildQuickBar(body,canvas);
    setupSideResize(body,'left');
    setupSideResize(body,'right');
    const state=panelState.get(body)!;
    dock(body,state,()=>{writePanels(body);applyPanels(body)});
    applyPanels(body);
    setupSheetGrips(body);
    wrap.addEventListener('click', function (e) {
      const btn = (e.target as Element).closest('.side-toggle');
      if (!btn) return;
      e.preventDefault();
      const p = readPanels(body);
      const side = btn.getAttribute('data-side') as Side;
      slideDock(body)
      p[side] = !p[side];
      /* 平板 / 手机上同时只开一个抽屉：开一边自动收起另一边 */
      if (window.innerWidth <= 1024 && p[side] === false) {
        p[side === 'left' ? 'right' : 'left'] = true;
      }
      body.classList.remove('sheet-expanded');
      writePanels(body);
      applyPanels(body, p);
      window.dispatchEvent(new Event('resize'));
    });
  }

  function refreshPanels(){
    for(const box of Object.values(cache)){
      const body=box?.querySelector<HTMLElement>('.tool-body,.tr-body');
      if(body&&panelState.has(body))applyPanels(body);
    }
  }
  window.addEventListener('ddb:lang',()=>queueMicrotask(refreshPanels));
  let lastCompact = compactLayout();
  window.addEventListener('resize', function () {
    refreshPanels();
    const compact = compactLayout();
    if (compact === lastCompact) return;
    lastCompact = compact;
    Object.keys(cache).forEach(function (k) {
      const box = cache[k];
      const body = box && box.querySelector<HTMLElement>('.tool-body');
      if (!body) return;
      const open = !compact;
      body.querySelectorAll('.m-acc').forEach(function (d) {
        d.classList.toggle('open', open);
        const h = d.querySelector<HTMLElement>('.m-acc-head');
        if (h) h.setAttribute('aria-expanded', open ? 'true' : 'false');
        const content=d.querySelector<HTMLElement>('.m-acc-body')
        if(content){
          if(!open&&content.contains(document.activeElement))h?.focus({preventScroll:true})
          content.inert=!open
        }
      });
    });
  });



Object.assign(window,{nkDecorateTool:decorateTool})
