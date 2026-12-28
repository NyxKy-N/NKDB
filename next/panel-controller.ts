import {reactElement,mount as mountView,Fragment,useLayoutEffect,useRef} from './react-ui'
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
type State={desktop:Desktop,mobile:Visibility,compact:boolean,resetAccordions?:boolean,outlineScroll?:number,visible?:Visibility,preferred?:Side,width:number,height:number,storageKey:string,handles:(()=>void)[]}
const sides:Side[]=['left','right']
const cache:Record<string,HTMLElement>={}
  const PANEL_KEY = DDB.keys?.panels || 'designerdb:v1:panels';
  const compactLayout = () => window.innerWidth <= 1024;
  const panelState = new WeakMap<HTMLElement,State>();
  function readPanels(body:HTMLElement) {
    const state=panelState.get(body)!;
    return compactLayout() ? state.mobile : state.visible??state.desktop;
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
    panelState.set(body,{storageKey,desktop,compact:compactLayout(),width:0,height:0,mobile:{left:true,right:true},handles:[]});
  }
  function writePanels(body:HTMLElement) {
    if(compactLayout())return;
    const {storageKey,desktop}=panelState.get(body)!;
    try { localStorage.setItem(storageKey,JSON.stringify(desktop)); } catch {}
  }
  // A temporary shortage must not overwrite pinned, resized or floating docks.
  // Reserve the working area first, then admit the active panel, then its peer.
  function panelWidth(side:Side,width:number){
    return side==='left'?224:Math.min(356,Math.max(280,width-960))
  }
  function availablePanels(body:HTMLElement,state:State,wasDesktop:boolean):Visibility {
    const {desktop,mobile,visible}=state
    if(body.matches('.tr-body'))return compactLayout()?mobile:desktop
    const focused=document.activeElement?.closest('.tool-left,.tool-right')
    const editing=focused&&body.contains(focused)?focused.matches('.tool-left')?'left':'right':null
    if(editing)state.preferred=editing
    if(compactLayout()){
      // Hand off focus on entry only. An explicit close must win even
      // while the keyboard or pointer is still on the sheet grip.
      if(wasDesktop&&editing){mobile[editing]=false;mobile[editing==='left'?'right':'left']=true}
      return mobile
    }
    const {width,height}=state
    if(!width)return desktop
    const reserve=Math.max(712,Math.min(760,Math.round(height*1.17)))
    const first=state.preferred??'right'
    const result={left:true,right:true}
    let free=width-16,used=0
    for(const side of [first,first==='left'?'right':'left'] as Side[]){
      if(desktop[side]&&editing!==side)continue
      if(body.classList.contains('nk-float-'+side)){result[side]=false;continue}
      const left=side==='left'
      const size=Math.max(left?224:280,Math.min(left?480:560,Math.floor(innerWidth*.35),
        desktop[left?'leftWidth':'rightWidth']||panelWidth(side,width)))
      const hysteresis=visible&&!visible[side]?16:0
      const required=used?reserve:left?844:924
      if(side===state.preferred||free-size>=required-hysteresis){
        free-=size
        result[side]=false
        used++
      }else if(!used)break
    }
    return result
  }
  // Keep the entire outgoing panel drawable until its actual slide/fade
  // finishes. A reversal invalidates the pending suspension immediately.
  const closing=new WeakMap<HTMLElement,object>()
  function suspendPanel(panel:HTMLElement,hidden:boolean){
    closing.delete(panel)
    if(!hidden){panel.removeAttribute('data-nk-parked');return}
    const run={}
    closing.set(panel,run)
    requestAnimationFrame(()=>{
      if(closing.get(panel)!==run||!panel.inert||!panel.isConnected)return
      const animations=panel.getAnimations().filter(a=>a.playState==='running'&&Number.isFinite(a.effect?.getComputedTiming().endTime))
      const park=()=>{
        if(closing.get(panel)!==run||!panel.inert)return
        closing.delete(panel)
        panel.setAttribute('data-nk-parked','')
      }
      if(animations.length)void Promise.allSettled(animations.map(a=>a.finished)).then(park)
      else park()
    })
  }
  function syncAccordions(body:HTMLElement,compact:boolean){
    for(const group of body.querySelectorAll<HTMLElement>('.m-acc')){
      const head=group.querySelector<HTMLElement>('.m-acc-head')
      const content=group.querySelector<HTMLElement>('.m-acc-body')
      if(compact&&content?.contains(document.activeElement)){
        // Keep a live search or edit visible. Otherwise move focus to
        // the summary before the folded content leaves the tab order.
        const active=document.activeElement
        if(active instanceof HTMLInputElement&&(active.type!=='search'||active.value)||
          active instanceof HTMLTextAreaElement||active instanceof HTMLElement&&active.isContentEditable)continue
        head?.focus({preventScroll:true})
      }
      group.classList.toggle('open',!compact)
      head?.setAttribute('aria-expanded',String(!compact))
      if(content&&content.inert!==compact)content.inert=compact
    }
  }
  function applyPanels(body:HTMLElement,resizeOnly=false) {
    const state=panelState.get(body)!
    // Read geometry once, before changing grid tracks or updating either grip.
    const width=body.clientWidth,height=body.clientHeight
    const compact=compactLayout()
    const wasDesktop=!state.compact
    if(compact!==state.compact){
      state.compact=compact
      state.resetAccordions=true
      resizeOnly=false
    }
    if(resizeOnly&&state.width===width&&state.height===height)return
    state.width=width
    state.height=height
    const p=availablePanels(body,state,wasDesktop)
    const changed=!state.visible||sides.some(side=>state.visible![side]!==p[side])
    // A skipped subtree has no scroll extent. Remember the desktop list
    // position before collapsing it, while layout is still clean.
    if(wasDesktop&&p.left&&state.visible&&!state.visible.left){
      state.outlineScroll=body.querySelector<HTMLElement>('#nk-panel-er-left')?.scrollTop
    }
    if(!compact&&state.visible&&changed)slideDock(body)
    if(state.resetAccordions&&!p.left){
      syncAccordions(body,compact)
      state.resetAccordions=false
    }
    if(changed)state.visible={left:p.left,right:p.right}
    if(!resizeOnly||changed)for(const side of sides){
      const left=side==='left', hidden=!!p[side];
      body.classList.toggle(left?'lb-collapsed':'rb-collapsed',hidden);
      const panel=body.querySelector<HTMLElement>(left?'.tool-left,.tr-src':'.tool-right');
      if(panel){
        const leaving=hidden&&!panel.inert&&!compactLayout()&&body.classList.contains('nk-slide')
        const inert=hidden&&(!compactLayout()||!panel.matches('.tr-src'))
        if(panel.inert!==inert){
          panel.inert=inert
          if(leaving)effect(panel,'page',[{opacity:1},{opacity:0}],120,springClose)
          if(panel.id==='nk-panel-er-left'){
            suspendPanel(panel,inert)
            if(!inert&&!compact&&state.outlineScroll){
              const top=state.outlineScroll
              state.outlineScroll=undefined
              requestAnimationFrame(()=>{
                if(!panel.inert&&panel.isConnected&&!compactLayout()&&!panel.contains(document.activeElement))
                  panel.scrollTop=top
              })
            }
          }
        }
      }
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
                if(left?.inert||small===compact)return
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
    canvas.appendChild(quick)
    let previous:string|undefined
    const update=()=>{
      const title=WS.t('Quick actions','Azioni rapide','快捷操作')
      const names=picks.map(src=>src.textContent?.trim()||'')
      const signature=JSON.stringify([title,names])
      if(previous!==signature){
        previous=signature
        quick.setAttribute('aria-label',title)
        mountView(reactElement(Fragment,null,picks.map((src,i)=>reactElement('button',{
          key:src.dataset.kind??String(i),type:'button',
          className:'btn btn--sm'+(src.classList.contains('btn--primary')?' btn--primary':''),
          'data-quick-op':src.dataset.kind,onClick:()=>src.click()
        },names[i]))),quick)
      }
      if(readPanels(body).left&&readPanels(body).right)quick.style.removeProperty('display')
      else quick.style.setProperty('display','none','important')
    }
    update()
    scrollEdges(quick)
    panelState.get(body)!.handles.push(update)
  }

  function setupSideResize(body:HTMLElement,side:Side,split=false){
    const left=side==='left';
    const direction=()=>left!==body.classList.contains('nk-swapped')?1:-1;
    const panel=body.querySelector<HTMLElement>(split?'.tr-src':'.tool-'+side);
    if(!panel)return;
    const layout=panelState.get(body)!;
    const {desktop,handles}=layout;
    const field=left?'leftWidth':'rightWidth',variable=split?'--tr-split':left?'--lbw':'--rbw';
    const grip=document.createElement('div');
    grip.dataset.i18nSkip='';
    grip.className='panel-divider divider-'+side;
    grip.tabIndex=0;
    grip.setAttribute('role','separator');
    grip.setAttribute('aria-orientation','vertical');
    body.appendChild(grip);
    const min=split?300:left?224:280;
    const max=()=>split?Math.max(min,layout.width-390):Math.min(left?480:560,Math.max(min,Math.floor(window.innerWidth*.35)));
    const clamp=(n:number)=>Math.max(min,Math.min(max(),Math.round(n)));
    const defaults=()=>split?Math.min(390,Math.max(300,Math.round(layout.width*.28))):panelWidth(side,layout.width);
    let drag:{x:number,id:number,width:number}|null=null;
    function draw(width:number){
      const size=clamp(width);
      if(body.style.getPropertyValue(variable)!==size+'px')body.style.setProperty(variable,size+'px')
      if(grip.getAttribute('aria-valuenow')!==String(size))grip.setAttribute('aria-valuenow',String(size))
    }
    function sync(){
      const compact=compactLayout();
      if(compact&&drag)end(null,false);
      const hidden=compact||readPanels(body)[side]
      if(grip.hidden!==hidden)grip.hidden=hidden
      if(compact){body.style.removeProperty(variable);return}
      // The zero track belongs to the dock. Preserve the expanded width so
      // a layout read while reopening cannot briefly invalidate the grid.
      if(grip.hidden)return
      const title=split?WS.t('Source width','Larghezza sorgente','来源宽度'):left?
        WS.t('Tools width','Larghezza strumenti','工具栏宽度'):WS.t('Details width','Larghezza dettagli','详情栏宽度');
      if(grip.getAttribute('aria-label')!==title){
        grip.setAttribute('aria-label',title)
        grip.title=title+' · '+WS.t('Drag or use arrows. Double-click to reset.','Trascina o usa le frecce. Doppio clic per ripristinare.','拖动或按方向键调整，双击重置。')
        grip.setAttribute('aria-valuemin',String(min))
      }
      const limit=String(max())
      if(grip.getAttribute('aria-valuemax')!==limit)grip.setAttribute('aria-valuemax',limit)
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
        if(!open&&panel?.contains(document.activeElement))
          body.querySelector<HTMLElement>('.side-toggle[data-side="'+side+'"]')?.focus({preventScroll:true})
        if (!open) body.classList.remove('sheet-expanded');
        const p = readPanels(body);
        p[side] = !open;
        if (window.innerWidth <= 1024 && open) {
          p[side === 'left' ? 'right' : 'left'] = true;
        }
        writePanels(body);
        applyPanels(body);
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
        else commit(false)
      })
    });
  }

  type ToggleProps={side:Side,controls:string,hidden:boolean,toggle:(side:Side)=>void}
  function PanelToggle({side,controls,hidden,toggle}:ToggleProps){
    const left=side==='left'
    const label=left
      ? (hidden?WS.t('Show tools','Mostra strumenti','展开工具栏'):WS.t('Close tools','Chiudi strumenti','关闭工具栏'))
      : (hidden?WS.t('Show details','Mostra dettagli','展开详情栏'):WS.t('Close details','Chiudi dettagli','关闭详情栏'))
    const text=hidden?(left?WS.t('Tools','Strumenti','工具'):WS.t('Details','Dettagli','详情')):WS.t('Close','Chiudi','关闭')
    const caption=useRef<HTMLSpanElement>(null),previous=useRef(text)
    useLayoutEffect(()=>{
      if(caption.current&&previous.current!==text)
        effect(caption.current,'page',[{opacity:.35,translate:'0 3px'},{opacity:1,translate:'0 0'}],130,springOpen)
      previous.current=text
    },[text])
    return reactElement('button',{type:'button',className:'side-toggle st-'+side,'data-side':side,
      'aria-controls':controls,'aria-expanded':!hidden,'aria-label':label,title:label,
      onClick:(e:import('react').MouseEvent)=>{e.preventDefault();toggle(side)}},
      reactElement('span',{className:'side-glyph','aria-hidden':'true'}),
      reactElement('span',{className:'side-caption',ref:caption},text))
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
    const controls=sides.flatMap(side=>{
      const panel=body.querySelector<HTMLElement>('.tool-'+side)
      if(!panel)return []
      if(!panel.id)panel.id='nk-panel-'+key+'-'+side
      return [{side,controls:panel.id}]
    })
    canvas.appendChild(wrap)
    initPanels(body,key)
    const toggle=(side:Side)=>{
      const p=readPanels(body)
      slideDock(body)
      const state=panelState.get(body)!
      if(compactLayout())p[side]=!p[side]
      else {
        state.desktop[side]=!p[side]
        state.preferred=p[side]?side:undefined
      }
      /* 平板 / 手机上同时只开一个抽屉：开一边自动收起另一边 */
      if (window.innerWidth <= 1024 && p[side] === false) {
        p[side === 'left' ? 'right' : 'left'] = true;
      }
      body.classList.remove('sheet-expanded');
      writePanels(body);
      applyPanels(body);
      window.dispatchEvent(new Event('resize'));
    }
    let displayed=''
    panelState.get(body)!.handles.push(()=>{
      const p=readPanels(body)
      const next=[p.left,p.right,WS.t('en','it','zh')].join('/')
      if(displayed===next)return
      displayed=next
      mountView(reactElement(Fragment,null,controls.map(({side,controls})=>
        reactElement(PanelToggle,{key:side,side,controls,hidden:p[side],toggle}))),wrap)
    })
    wrapAccordions(box);
    if(key==='ra')buildQuickBar(body,canvas);
    setupSideResize(body,'left');
    setupSideResize(body,'right');
    const state=panelState.get(body)!;
    dock(body,state,()=>{state.preferred=undefined;writePanels(body);applyPanels(body)});
    const observe=new ResizeObserver(([entry])=>{
      // A window resize has already refreshed this body. Also support
      // container-only changes (wrapping toolbars and embedded layouts).
      const size=entry.borderBoxSize?.[0]
      if(size&&Math.round(size.inlineSize)===state.width&&Math.round(size.blockSize)===state.height)return
      if(body.isConnected&&entry.contentRect.width)applyPanels(body)
    })
    observe.observe(body)
    box.addEventListener('click',event=>{
      if(compactLayout()||state.desktop.right||!state.visible?.right||!(event.target instanceof Element))return
      if(!event.target.closest('[data-act=add-entity],[data-act=add-rel],[data-act=add-col],[data-act=add-attr-sel],.outline-item,[data-attr-node]'))return
      state.preferred='right'
      applyPanels(body)
    },true)
    body.addEventListener('focusin',event=>{
      const panel=(event.target as Element).closest('.tool-left,.tool-right')
      if(panel)state.preferred=panel.matches('.tool-left')?'left':'right'
    })
    applyPanels(body);
    setupSheetGrips(body);

  }

  function refreshPanels(resizeOnly=false){
    for(const box of Object.values(cache)){
      const body=box?.querySelector<HTMLElement>('.tool-body,.tr-body');
      if(body?.isConnected&&panelState.has(body))applyPanels(body,resizeOnly);
    }
  }
  window.addEventListener('ddb:lang',()=>queueMicrotask(refreshPanels));
  window.addEventListener('resize', event=>refreshPanels(event.isTrusted));
Object.assign(window,{nkDecorateTool:decorateTool})
