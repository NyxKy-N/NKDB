import {allows,effect,stopEffect} from './surface-effect'
import {springClose,springOpen} from './container-motion'
import {createPanelStore,mount as mountRoot,reactElement,nativeRef} from './react-ui'
import type {Translate} from './projects'
declare const WS:{t:Translate}
type Metrics={
  rttMs:number|null,peers:number,pendingBytes:number,pendingEdits:number,
  sentBytes:number,receivedBytes:number,pendingSave:boolean,saveFailed:boolean,viewsPending:boolean
}
declare const DDB:{room?:{active:boolean,diagnostics():{metrics?:Metrics}}}
declare global { interface Window {nkRenderSample?:(start:number)=>void} }

const bytes=(n:number|undefined)=>n===undefined||!Number.isFinite(n)?'—':
  n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KiB':(n/1048576).toFixed(1)+' MiB'
const ms=(n?:number|null)=>n==null?'—':n.toFixed(1)+' ms'
let closeCurrent:(()=>void)|undefined
export function monitorLabel(){return WS.t('Performance','Prestazioni','性能诊断')}

// A bounded session. No sampling outside the open monitor. Never serialize
// events, room identifiers, model values or peer names into the display.
export function openMonitor(trigger:HTMLElement){
  closeCurrent?.()
  const abort=new AbortController(),{signal}=abort
  const host=document.createElement('aside')
  host.className='nk-perf'
  host.dataset.i18nSkip=''
  host.setAttribute('aria-label',monitorLabel())
  const target=trigger.closest('.modal')??document.fullscreenElement??document.body
  target.append(host)
  const panelStore=createPanelStore()
  const rows=panelStore.field<[string,string][]>([])
  let samples:number[]=[],last=0,frame=0,lastPaint:number|undefined,interval=0
  const longReport=panelStore.field('')
  let longCount=0,longest=0
  if(typeof PerformanceObserver!=='undefined'&&PerformanceObserver.supportedEntryTypes?.includes('longtask')){
    const observer=new PerformanceObserver(list=>{
      if(document.hidden)return
      for(const row of list.getEntries()){
        longCount++
        longest=Math.max(longest,row.duration)
      }
    })
    observer.observe({type:'longtask'})
    signal.addEventListener('abort',()=>observer.disconnect(),{once:true})
  }
  const t=WS.t
  function report(){
    if(!host.isConnected){close();return}
    if(document.hidden)return
    const m=DDB.room?.active?DDB.room.diagnostics().metrics:undefined
    const heap=(performance as Performance&{memory?:{usedJSHeapSize:number}}).memory
    const sorted=samples.slice().sort((a,b)=>a-b)
    const p95=sorted[Math.ceil(sorted.length*.95)-1]
    const results:[string,string][]=[
      [t('Frame interval · P95','Intervallo frame · P95','帧间隔 · P95'),ms(p95)],
      [t('Last UI refresh','Ultimo aggiornamento UI','上次界面刷新'),ms(lastPaint)],
      [t('JS heap','Heap JS','JS 堆'),bytes(heap?.usedJSHeapSize)]
    ]
    type Phase={count:number,slow:number,max:number}
    const save=Reflect.get(window,Symbol.for('nkdb.aurora.timing')) as {
      intent:number,confirmed:number,firstCallback?:number,firstSweepTick?:number,released?:number,
      pressFrames?:Phase,sweepFrames?:Phase
    }|undefined
    if(save?.confirmed){
      const offset=(v?:number)=>ms(v===undefined?undefined:v-save.intent)
      results.push([t('Save · confirmation','Salva · conferma','保存 · 写入确认'),offset(save.confirmed)])
      if(save.pressFrames&&save.sweepFrames){
        const tail=(s:Phase)=>ms(s.max)+' · '+s.slow+'/'+s.count
        results.push([t('First callback','Primo callback','首次帧回调'),offset(save.firstCallback)],
          [t('Sweep start','Inizio onda','光带起点'),offset(save.firstSweepTick)],
          [t('Release','Rilascio','图层回收'),offset(save.released)],
          [t('Press · max / >33 ms','Pressione · max / >33 ms','按压 · 最长 / >33 ms'),tail(save.pressFrames)],
          [t('Sweep · max / >33 ms','Onda · max / >33 ms','光带 · 最长 / >33 ms'),tail(save.sweepFrames)])
      }
    }
    if(m){
      const state=m.saveFailed?t('Save failed','Salvataggio fallito','保存失败'):
        m.viewsPending||m.pendingEdits?t('Syncing','Sincronizzazione','同步中'):
        m.pendingSave?t('Saving','Salvataggio','保存中'):t('Idle','In attesa','空闲')
      results.push(['P2P',state],
        [t('Other members','Altri membri','其他成员'),String(m.peers)],
        [t('Highest RTT','RTT massimo','最高往返延迟'),ms(m.rttMs)],
        [t('Edits waiting','Modifiche in attesa','待发增量'),m.pendingEdits+' · '+bytes(m.pendingBytes)],
        [t('Sent','Inviati','已发送'),bytes(m.sentBytes)],
        [t('Received','Ricevuti','已接收'),bytes(m.receivedBytes)])
    }else results.push(['P2P',t('Not connected','Non connesso','未连接')])
    longReport.value=longCount?t('Long tasks · max','Attività lunghe · max','长任务 · 最长')+' '+longCount+' · '+ms(longest):''
    rows.value=results
  }
  function tick(now:number){
    if(last&&now>last){
      if(samples.length>=240)samples.shift()
      samples.push(now-last)
    }
    last=now
    frame=requestAnimationFrame(tick)
  }
  function visibility(){
    cancelAnimationFrame(frame)
    clearInterval(interval)
    last=0;samples=[];longCount=0;longest=0
    if(document.hidden)return
    report()
    if(!signal.aborted){
      frame=requestAnimationFrame(tick)
      interval=window.setInterval(report,650)
    }
  }
  function swap(){
    const left=host.getBoundingClientRect().left
    stopEffect(host)
    host.classList.toggle('nk-perf-left')
    const dx=left-host.getBoundingClientRect().left
    effect(host,'layout',[{translate:dx+'px 0'},{translate:'0 0'}],240,springOpen)
  }
  function close(animate=false){
    if(signal.aborted)return
    abort.abort()
    cancelAnimationFrame(frame)
    clearInterval(interval)
    const restore=host.contains(document.activeElement)
    delete window.nkRenderSample
    closeCurrent=undefined
    const destroy=()=>{
      stopEffect(host)
      mountRoot(null,host)
      host.remove()
      if(closeCurrent===destroy)closeCurrent=undefined
      if(restore&&trigger.isConnected&&document.activeElement===document.body)trigger.focus({preventScroll:true})
    }
    if(!animate||!allows('dialog'))return destroy()
    closeCurrent=destroy
    const pos=getComputedStyle(host).translate
    host.inert=true
    host.classList.replace('nk-perf','nk-perf-exit')
    effect(host,'dialog',[{opacity:1,translate:pos},{opacity:0,scale:'.96',translate:pos,transform:'translateY(8px)'}],150,springClose,destroy)
  }
  const action=(label:string,run:()=>void,icon:string)=>reactElement('button',{type:'button',className:'btn btn--sm',
    title:label,'aria-label':label,ref:nativeRef({events:{onClick:run}})},icon)
  const app=panelStore.view(()=>[
    reactElement('header',null,[reactElement('strong',null,monitorLabel()),
      action(t('Switch side','Cambia lato','切换位置'),swap,'⇄'),
      action(t('Close','Chiudi','关闭'),()=>close(true),'×')]),
    reactElement('dl',null,rows.value.flatMap(([label,value])=>[reactElement('dt',null,label),reactElement('dd',null,value)])),
    longReport.value?reactElement('small',null,longReport.value):null
  ])
  closeCurrent=close
  window.nkRenderSample=start=>{lastPaint=performance.now()-start}
  mountRoot(reactElement(app,null),host)
  host.style.transformOrigin='right bottom'
  effect(host,'dialog',[{scale:'.91',translate:'0 10px',opacity:0},{}],210,springOpen)
  host.querySelector('button')?.focus({preventScroll:true})
  host.addEventListener('keydown',e=>{
    if(e.key==='Escape'){e.stopPropagation();e.preventDefault();close(true)}
  },{signal})
  document.addEventListener('visibilitychange',visibility,{signal})
  for(const name of ['pagehide','hashchange','ddb:lang'])window.addEventListener(name,()=>close(),{signal})
  document.addEventListener('fullscreenchange',()=>close(),{signal})
  visibility()
}
