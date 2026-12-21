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
      if(panel)panel.inert=hidden&&(!compactLayout()||!panel.matches('.tr-src'));
      const button=body.querySelector<HTMLElement>('.side-toggle[data-side="'+side+'"]');
      if(!button)continue;
      const label=left
        ? (hidden?WS.t('Show tools','Mostra strumenti','展开工具栏'):WS.t('Close tools','Chiudi strumenti','关闭工具栏'))
        : (hidden?WS.t('Show details','Mostra dettagli','展开详情栏'):WS.t('Close details','Chiudi dettagli','关闭详情栏'));
      const short=left?WS.t('Tools','Strumenti','工具'):WS.t('Details','Dettagli','详情');
      const caption=button.querySelector<HTMLElement>('.side-caption')!;
      const text=hidden?short:WS.t('Close','Chiudi','关闭');
      if(caption.textContent!==text)caption.textContent=text;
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
            const wrapBody = document.createElement('div');
            wrapBody.className = 'm-acc-body';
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
              acc.classList.toggle('open', next);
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
      btn.textContent = src.textContent?.trim()||'';
      btn.addEventListener('click', function () { src.click(); });
      quick.appendChild(btn);
    });
    canvas.appendChild(quick);
    panelState.get(body)!.handles.push(()=>{
      if(readPanels(body).left)quick.style.removeProperty('display')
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
    const defaults=()=>split?body.clientWidth*.42:left?224:356;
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

      let startY = 0;
      let dy = 0;
      let active = false;
      grip.addEventListener('pointerdown', function (e) {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        active = true;
        startY = e.clientY;
        dy = 0;
        grip.classList.add('is-dragging');
        try { grip.setPointerCapture(e.pointerId); } catch (err) {}
        e.preventDefault();
      });
      grip.addEventListener('pointermove', function (e) {
        if (!active) return;
        dy = e.clientY - startY;
        body.classList.add('sheet-dragging');
        if (panel) {
          const maxDown = Math.max(120, panel.getBoundingClientRect().height);
          const clamped = Math.max(0, Math.min(dy, maxDown));
          panel.style.transform = 'translateY(' + clamped + 'px)';
        }
        grip.style.transform = 'translateY(' + (dy < 0 ? Math.max(dy / 4, -12) : 0) + 'px)';
      });
      function end() {
        if (!active) return;
        active = false;
        body.classList.remove('sheet-dragging');
        grip.classList.remove('is-dragging');
        grip.style.transform = '';
        if (panel) panel.style.transform = '';
        if (dy >= 22) commit(false);
        dy = 0;
      }
      grip.addEventListener('pointerup', end);
      grip.addEventListener('pointercancel', ()=>{dy=0;end()});
      grip.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
        e.preventDefault();
        const p = readPanels(body);
        commit(!!p[side]);
      });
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
        const h = d.querySelector('.m-acc-head');
        if (h) h.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
    });
  });



Object.assign(window,{nkDecorateTool:decorateTool})
