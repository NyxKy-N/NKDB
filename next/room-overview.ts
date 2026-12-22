import {effect} from './surface-effect'
import {springClose} from './container-motion'
import {DETAIL_REGION,detailKey,type Overview} from '../tools/collab/overview'
import type {Translate} from './projects'

// The preview never writes local drafts. Only a leader-issued region can submit a live rename or move.
// Its camera and coordinates are not part of an editor draft or room state.
export function roomOverview(model:Overview,t:Translate,request:(x:number,y:number,requestId?:number)=>void,allowInsert=false,notify?:(message:string)=>void){
  const area=document.querySelector<HTMLElement>('#erCanvas')
  if(!area)return
  const panel=document.createElement('section')
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')
  if(!ctx)return
  const bar=document.createElement('div'), label=document.createElement('span')
  const title=allowInsert?t('Preview','Anteprima','预览'):t('Read-only preview','Anteprima in sola lettura','只读预览')
  panel.className='nk-room-preview'
  panel.dataset.i18nSkip=''
  panel.setAttribute('aria-label',title)
  panel.style.cssText='position:fixed;z-index:90;overflow:hidden;background:var(--canvas);color:var(--ink);border:1px solid var(--border);border-radius:12px;display:flex;flex-direction:column'
  bar.className='nk-preview-bar'
  label.style.cssText='flex:1;min-width:0;font:500 13px/1.45 system-ui'
  label.setAttribute('role','status')
  label.textContent=title+' · '+model.nodes.length+' / '+model.total+' '+t('entities','entità','个实体')+' · '+t('Syncing…','Sincronizzazione…','正在同步…')
  bar.append(label)
  canvas.tabIndex=0
  canvas.setAttribute('aria-label',t('Drag to pan, scroll to zoom','Trascina per spostare, scorri per ingrandire','拖动平移，滚动缩放'))
  canvas.style.cssText='width:100%;height:0;flex:1;cursor:grab;touch-action:none'
  panel.append(bar,canvas)
  let x=0,y=0,z=1,scale=1,width=0,height=0,frame=0
  let xs=model.nodes.map(n=>n[0]),ys=model.nodes.map(n=>n[1])
  const left=Math.min(...xs),top=Math.min(...ys),right=Math.max(...xs),bottom=Math.max(...ys)
  const system=matchMedia('(prefers-color-scheme:dark)')
  function palette(){
    const style=getComputedStyle(panel)
    const color=(key:string)=>style.getPropertyValue('--'+key).trim()
    return {accent:color('accent'),bg:color('panel'),ink:color('ink')}
  }
  let colors:ReturnType<typeof palette>
  const refresh=()=>{colors=palette();schedule()}
  const theme=new MutationObserver(refresh)
  const draw=()=>{
    frame=0
    ctx.clearRect(0,0,width,height)
    ctx.save()
    ctx.translate(x,y)
    ctx.scale(z,z)
    ctx.strokeStyle=colors.accent
    ctx.lineWidth=1.5/z
    ctx.beginPath()
    for(const [a,b] of model.edges){
      ctx.moveTo(xs[a],ys[a])
      ctx.lineTo(xs[b],ys[b])
    }
    ctx.stroke()
    ctx.font='600 18px system-ui'
    ctx.textAlign='center'
    ctx.textBaseline='middle'
    const {bg,ink}=colors
    for(const [u,v,name] of model.nodes){
      if((u+94)*z+x<0||(u-94)*z+x>width||(v+24)*z+y<0||(v-24)*z+y>height)continue
      ctx.fillStyle=bg
      ctx.beginPath()
      ctx.roundRect(u-94,v-24,188,48,8)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle=ink
      ctx.fillText(name,u,v,168)
    }
    ctx.restore()
  }
  const schedule=()=>{frame ||= requestAnimationFrame(draw)}
  let timer=0,retry=0,serial=0,nextRequestAt=0
  const initial=model
  const cache=new Map<string,Overview>()
  let target:{key:string,id:number,at:number,loaded:boolean}|undefined
  let tagged=false,legacyInFlight=0
  let regionPrefix=DETAIL_REGION
  function key(){return Math.round((width/2-x)/z)+','+Math.round((height/2-y)/z)}
  let listNames:((tile:Overview)=>void)|undefined
  function show(tile:Overview){
    model=tile
    listNames?.(tile)
    xs=tile.nodes.map(n=>n[0]);ys=tile.nodes.map(n=>n[1])
    schedule()
  }
  function ask(){
    clearTimeout(timer)
    timer=window.setTimeout(()=>{
      const now=performance.now(),centre=key()
      if(target&&target.key===centre&&(target.loaded||now-target.at<1000))return
      clearTimeout(retry)
      const id=(allowInsert?regionPrefix*256:0)+ ++serial
      target={key:centre,id,at:now,loaded:false}
      delete panel.dataset.region
      const cached=cache.get(centre)
      if(cached){
        target.loaded=true
        panel.dataset.region='loaded'
        show(cached)
        return
      }
      const u=Math.round((width/2-x)/z),v=Math.round((height/2-y)/z)
      nextRequestAt=performance.now()+220
      request(u,v,id)
      // Older hosts ignore extended requests. Never have two untagged
      // requests in flight, as their replies cannot be distinguished.
      // A busy host can skip a region while applying another guest's
      // edit. Retry with the same grant ID before assuming a legacy peer.
      const awaiting=()=>target?.id===id&&!target.loaded&&key()===centre
      retry=window.setTimeout(()=>{
        if(!awaiting())return
        request(u,v,id)
        retry=window.setTimeout(()=>{
          if(!awaiting())return
          if(tagged)request(u,v,id)
          else if(!legacyInFlight){legacyInFlight=id;request(u,v)}
        },520)
      },280)
    // Resolve the first pan immediately. Keep subsequent requests outside
    // the host rate limit, including during continuous motion.
    },Math.max(0,nextRequestAt-performance.now()))
  }
  function update(tile:Overview){
    const id=tile.requestId??legacyInFlight
    if(tile.requestId!==undefined)tagged=true
    else legacyInFlight=0
    // Also reject late replies during the debounce window before the
    // next request has been sent, and after Fit, resize or dismissal.
    if(!target||target.loaded||target.id!==id||target.key!==key())return
    clearTimeout(retry)
    // Older v6 leaders recognize the names prefix yet issue live grants
    // only for 81. Retry with their format once, retaining the read-only
    // names if a non-leader or a legacy sender cannot offer live edits.
    if(allowInsert&&regionPrefix===DETAIL_REGION&&tile.names?.length&&!tile.rename&&!tile.details){
      regionPrefix=0x4e4b81
      show(tile)
      target=undefined
      ask()
      return
    }
    target.loaded=true
    if(cache.size>=8)cache.delete(cache.keys().next().value!)
    // Live grants belong to one request. Never replay a cached grant
    // after leaving and revisiting its region.
    if(!tile.rename&&!tile.move)cache.set(target.key,tile)
    panel.dataset.region='loaded'
    show(tile)
  }
  let fitted:DOMRect|undefined
  // The host can resize while fonts and sidebars settle. Only an explicit
  // Fit resets the tile, its edit grant and the user's in-progress text.
  const sizeCanvas=()=>{
    const bounds=area.getBoundingClientRect()
    fitted=bounds
    Object.assign(panel.style,{left:bounds.x+'px',top:bounds.y+'px',width:bounds.width+'px',height:bounds.height+'px'})
    width=canvas.clientWidth
    height=canvas.clientHeight
    const pixel=Math.min(devicePixelRatio||1,2,4096/Math.max(1,width,height))
    canvas.width=Math.round(width*pixel)
    canvas.height=Math.round(height*pixel)
    ctx.setTransform(pixel,0,0,pixel,0,0)
  }
  const fit=()=>{
    clearTimeout(timer)
    clearTimeout(retry)
    target=undefined
    show(initial)
    delete panel.dataset.region
    sizeCanvas()
    scale=z=Math.max(.00001,Math.min(1.25,width/(right-left+252),height/(bottom-top+120)))
    x=(width-z*(right+left))/2
    y=(height-z*(top+bottom))/2
    cancelAnimationFrame(frame)
    draw()
  }
  function zoom(amount:number,u=width/2,v=height/2){
    const target=Math.max(scale*.6,Math.min(z*amount,4))
    x=u+(x-u)*target/z
    y=v+(y-v)*target/z
    z=target
    if(u!==width/2||v!==height/2)ask()
    schedule()
  }
  const navigation=document.createElement('div')
  navigation.className='nk-preview-nav'
  navigation.setAttribute('role','group')
  navigation.ariaLabel=t('Zoom','Zoom','缩放')
  bar.append(navigation)
  const controls:[string,string,()=>void][]=[
    ['−',t('Zoom out','Riduci','缩小'),()=>zoom(.75)],
    ['+',t('Zoom in','Ingrandisci','放大'),()=>zoom(1.33)],
    [t('Fit','Adatta','适应'),t('Fit preview','Adatta anteprima','适应预览'),fit]
  ]
  for(const [text,hint,click] of controls){
    const button=document.createElement('button')
    button.className='btn'
    button.type='button'
    button.style.minWidth='32px'
    button.textContent=text
    button.setAttribute('aria-label',hint)
    button.onclick=click
    navigation.append(button)
  }
  canvas.onwheel=e=>{
    e.preventDefault()
    zoom(Math.exp(-Math.sign(e.deltaY)*.18),e.offsetX,e.offsetY)
  }
  let drag:{id:number,x:number,y:number}|undefined
  canvas.onpointerdown=e=>{
    if(drag||e.button!==0)return
    drag={id:e.pointerId,x:e.clientX-x,y:e.clientY-y}
    canvas.setPointerCapture(e.pointerId)
    canvas.style.cursor='grabbing'
  }
  canvas.onpointermove=e=>{
    if(drag?.id!==e.pointerId)return
    x=e.clientX-drag.x
    y=e.clientY-drag.y
    schedule()
  }
  canvas.onlostpointercapture=()=>{if(drag)ask();drag=undefined;canvas.style.cursor='grab'}
  panel.onkeydown=e=>{
    e.stopPropagation()
    if(e.target!==canvas)return
    if(e.key==='+'||e.key==='=')zoom(1.33)
    else if(e.key==='-')zoom(.75)
    else if(e.key==='0')fit()
    else if(e.key==='ArrowRight')x-=40
    else if(e.key==='ArrowLeft')x+=40
    else if(e.key==='ArrowDown')y-=40
    else if(e.key==='ArrowUp')y+=40
    else return
    e.preventDefault()
    if(e.key.startsWith('Arrow'))ask()
    schedule()
  }
  // Local intent only. Never assign the sparse preview to the shared model.
  const queued:({x:number,y:number}|{id:string,before:string,after:string})[]=[]
  if(allowInsert){
    const row=document.createElement('div')
    row.className='nk-preview-quick'
    row.setAttribute('role','group')
    row.ariaLabel=t('Nearby editing','Modifiche locali','附近编辑')
    const add=document.createElement('button'),cancel=document.createElement('button'),count=document.createElement('span')
    count.setAttribute('role','status')
    add.dataset.queueEntity=''
    cancel.dataset.cancelEntity=''
    for(const button of [add,cancel]){button.type='button';button.className='btn'}
    add.textContent=t('+ Entity at center','+ Entità al centro','+ 在中心添加实体')
    cancel.textContent=t('Undo last','Annulla ultimo','撤销上一个')
    function refresh(){
      cancel.disabled=!queued.length
      add.disabled=queued.length>=12
      count.textContent=t('Pending until sync completes','In attesa della sincronizzazione','待同步完成后加入')+' · '+queued.length
    }
    add.onclick=()=>{
      if(queued.length>=12 || !width || !height)return
      const u=Math.round((width/2-x)/z),v=Math.round((height/2-y)/z)
      if(!Number.isSafeInteger(u)||!Number.isSafeInteger(v))return
      queued.push({x:u,y:v})
      refresh()
    }
    cancel.onclick=()=>{queued.pop();refresh();selection()}
    refresh()
    const nearby=document.createElement('button')
    nearby.type='button'
    nearby.className='btn'
    nearby.textContent=t('Load nearby names','Carica nomi vicini','加载附近名称')
    // A cached read-only tile may outlive a leader election. Ask for a
    // fresh grant without discarding the user's existing queued operations.
    nearby.onclick=()=>{
      if(target&&!target.loaded&&performance.now()-target.at<1000)return
      cache.delete(key())
      target=undefined
      ask()
    }
    const names=document.createElement('select'),input=document.createElement('input')
    const rename=document.createElement('button')
    rename.type='button'
    rename.className='btn'
    rename.textContent=t('Queue rename','Accoda rinomina','排队改名')
    names.setAttribute('aria-label',t('Nearby element','Elemento vicino','附近元素'))
    input.placeholder=t('New name','Nuovo nome','新名称')
    input.setAttribute('aria-label',input.placeholder)
    names.style.maxWidth=input.style.maxWidth='11em'
    input.maxLength=128
    rename.dataset.queueRename=''
    const instant=document.createElement('button')
    instant.type='button'
    instant.className='btn'
    instant.dataset.liveRename=''
    instant.textContent=t('Rename now','Rinomina ora','立即改名')
    instant.title=t('Send immediately. Cannot be undone in preview.','Invia subito. Non annullabile in anteprima.','立即提交，预览中无法撤销。')
    const move=document.createElement('button')
    move.className='btn'
    move.type='button'
    move.dataset.liveMove=''
    move.textContent=t('Move to view center','Sposta al centro della vista','移至视口中心')
    move.title=t('Move immediately. Cannot be undone in preview.','Sposta subito. Non annullabile in anteprima.','立即移动，预览中无法撤销。')
    const sent=new Set<string>()
    const addField=document.createElement('button'),connect=document.createElement('button'),to=document.createElement('select')
    for(const button of [addField,connect]){button.type='button';button.className='btn'}
    addField.dataset.liveField=''
    connect.dataset.liveLink=''
    connect.textContent=t('+ Relationship','+ Relazione','+ 关系')
    to.setAttribute('aria-label',t('Second entity','Seconda entità','另一端实体'))
    to.style.maxWidth='11em'
    const chooseEnd=t('Link to…','Collega a…','连接到…')
    const token=(id:string)=>model.requestId+':'+id
    const detailSelected=()=>names.selectedIndex>=(model.names?.length||0)
    const selection=()=>{
      const used=sent.has(token(names.value))
      rename.disabled=used||detailSelected()
      instant.disabled=used||queued.some(q=>'id' in q&&q.id===names.value)
      move.disabled=instant.disabled||detailSelected()
      const path=model.details?.[names.selectedIndex-(model.names?.length||0)]?.[1]
      addField.hidden=!model.insert||!names.value||(path?.length??0)>2
      addField.textContent=path?.length===2?t('+ Sub-attribute','+ Sottoattributo','+ 子属性'):t('+ Attribute','+ Attributo','+ 属性')
      addField.disabled=instant.disabled
      to.hidden=connect.hidden=!model.insert||detailSelected()||to.options.length<3
      for(const option of to.options)option.disabled=!!option.value&&(option.value===names.value||sent.has(token(option.value)))
      if(to.selectedOptions[0]?.disabled)to.value=''
      connect.disabled=instant.disabled||!to.value
      row.dataset.mode=detailSelected()?'detail':'entity'
      for(const field of [rename,move])field.classList.toggle('is-hidden',detailSelected())
    }
    to.onchange=selection
    async function insert(link:boolean){
      const tile=model,key=names.value,end=to.value,name=input.value.trim()
      if(!tile.insert||!key||(link?connect:addField).disabled)return
      if(!name){input.focus();return}
      const marks=(link?[key,end]:[key]).map(token)
      marks.forEach(id=>sent.add(id))
      selection()
      const ok=await tile.insert(key,link?{add:'link',name,end}:{add:'field',name})
      if(ok===false)marks.forEach(id=>sent.delete(id))
      if(model===tile&&ok){
        if(input.value.trim()===name)input.value=''
        panel.dataset.liveInserted=name
        if(link){
          const a=tile.names!.findIndex(n=>n[0]===key),b=tile.names!.findIndex(n=>n[0]===end)
          if(a>=0&&b>=0){tile.edges.push([a,b]);schedule()}
        }
      }
      selection()
      notify?.(ok?t('Added','Aggiunto','已添加'):ok===null?
        t('Check after sync','Controlla dopo la sincronizzazione','请在同步后检查'):
        t('Not added. Refresh access or change the name.','Non aggiunto. Aggiorna accesso o cambia nome.','未添加，请刷新权限或更换名称。'))
    }
    addField.onclick=()=>insert(false)
    connect.onclick=()=>insert(true)
    move.onclick=async()=>{
      const index=names.selectedIndex,entry=options[index],tile=model
      if(!entry||!tile.move||move.disabled||!width||!height)return
      const id=entry[0],u=Math.round((width/2-x)/z),v=Math.round((height/2-y)/z)
      const grant=token(id)
      sent.add(grant)
      selection()
      const ok=await tile.move(id,u,v)
      if(ok){
        panel.dataset.liveMoved=id
        tile.nodes[index][0]=u
        tile.nodes[index][1]=v
        if(model===tile){xs[index]=u;ys[index]=v;schedule()}
      }else if(ok===false){
        sent.delete(grant)
        nearby.hidden=false
        selection()
      }
      notify?.(ok?t('Moved','Spostato','移动已提交'):ok===null?
        t('Check position after sync','Controlla la posizione dopo la sincronizzazione','请在同步后检查位置'):
        t('Move skipped. Refresh access.','Spostamento ignorato. Aggiorna accesso.','移动未应用，请刷新权限。'))
    }
    instant.onclick=async()=>{
      const index=names.selectedIndex,entry=options[index],after=input.value.trim()
      if(!entry||!after||!model.rename||instant.disabled)return
      const [id,before]=entry
      if(after===before)return
      const grant=token(id)
      sent.add(grant)
      selection()
      input.value=''
      const ok=await model.rename(id,after)
      if(ok===false){
        sent.delete(grant)
        if(token(names.value)===grant&&!input.value)input.value=after
        nearby.hidden=false
        selection()
      }
      if(ok){
        panel.dataset.liveApplied=id
        if(options.includes(entry)){
          entry[1]=after
          names.options[index].textContent=prefixes[index]+after
          if(index<(model.names?.length||0)){
            model.nodes[index][2]=after.slice(0,18)
            schedule()
          }
        }
      }
      notify?.(ok?t('Rename applied','Rinomina applicata','改名已提交'):ok===null?
        t('No confirmation. Check the name after sync.','Nessuna conferma. Verifica dopo la sincronizzazione.','未收到确认，请在同步后检查名称。'):
        t('Rename skipped. Check the current element.','Rinomina non applicata. Controlla l’elemento.','改名未应用，请核对当前元素。'))
    }
    let options:NonNullable<Overview['names']>=[]
    let prefixes:string[]=[]
    listNames=tile=>{
      options=[...(tile.names||[])]
      prefixes=options.map(()=>'')
      const items=options.map(([id,text])=>new Option(text,id))
      to.replaceChildren(new Option(chooseEnd,''),...options.map(([id,text])=>new Option(text,id)))
      names.replaceChildren(...items)
      if(tile.rename&&tile.details?.length){
        const relation=document.createElement('optgroup'),fields=document.createElement('optgroup')
        relation.label=t('Relationships','Relazioni','关系')
        fields.label=t('Attributes','Attributi','属性')
        const paths=new Map(options.map(([id,text])=>['0:'+id.length+':'+id,text]))
        for(const [index,[kind,path,text]] of tile.details.entries()){
          let keyPath=kind+''
          for(let i=0;i<path.length-1;i++)keyPath+=':'+path[i].length+':'+path[i]
          const prefix=path.length===1?'':(paths.get(keyPath)||path[0])+' › '
          const last=path[path.length-1]
          paths.set(keyPath+':'+last.length+':'+last,prefix+text)
          const key=detailKey(index)
          options.push([key,text])
          prefixes.push(prefix)
          const option=new Option(prefix+text,key)
          option.dataset.kind=path.length===1?'relationship':'attribute'
          if(path.length===1)relation.append(option)
          else fields.append(option)
        }
        if(relation.children.length)names.append(relation)
        if(fields.children.length)names.append(fields)
      }
      names.hidden=input.hidden=rename.hidden=!options.length
      instant.hidden=!tile.rename||!options.length
      move.hidden=!tile.move||!options.length
      selection()
      nearby.hidden=false
      nearby.textContent=options.length
        ?t('Refresh access','Aggiorna accesso','刷新编辑权限')
        :t('Edit nearby elements','Modifica elementi vicini','编辑附近元素')
      input.value=''
    }
    names.onchange=()=>{input.value='';selection();input.focus()}
    // Pick directly from the loaded tile. A short click must not trigger
    // another region request, which would wipe the selected name.
    canvas.onpointerup=e=>{
      if(!drag||drag.id!==e.pointerId||!options.length||
        Math.hypot(e.clientX-drag.x-x,e.clientY-drag.y-y)>4)return
      const u=(e.offsetX-x)/z,v=(e.offsetY-y)/z
      for(let i=(model.names?.length||0)-1;i>=0;i--){
        if(Math.abs(xs[i]-u)>94||Math.abs(ys[i]-v)>24)continue
        drag=undefined
        names.selectedIndex=i
        selection()
        input.value=options[i][1]
        input.focus()
        input.select()
        return
      }
    }
    input.addEventListener('keydown',e=>{
      if(e.key==='Enter'&&!e.isComposing){e.preventDefault();(detailSelected()?instant:rename).click()}
    })
    rename.onclick=()=>{
      const entry=options[names.selectedIndex],after=input.value.trim()
      if(!entry||!after)return
      const [id,before]=entry
      if(detailSelected()||sent.has(token(id)))return
      const previous=queued.findIndex(q=>'id' in q&&q.id===id)
      if(previous<0&&queued.length>=12)return
      if(previous>=0)queued.splice(previous,1)
      if(after!==before)queued.push({id,before,after})
      selection()
      input.value=''
      refresh()
    }
    listNames(model)
    row.append(add,nearby,names,input,rename,instant,move,addField,to,connect,cancel,count)
    panel.append(row)
  }
  document.body.append(panel)
  colors=palette()
  theme.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','data-accent']})
  system.addEventListener('change',refresh)
  const resize=new ResizeObserver(()=>{
    // Its initial notification must not undo the first pan or zoom.
    const b=area.getBoundingClientRect()
    if(fitted && b.width===fitted.width && b.height===fitted.height &&
       b.x===fitted.x && b.y===fitted.y && width===canvas.clientWidth && height===canvas.clientHeight)return
    if(!fitted||!width||!height){fit();return}
    const oldW=width,oldH=height
    sizeCanvas()
    x+=(width-oldW)/2
    y+=(height-oldH)/2
    schedule()
  })
  resize.observe(area)
  resize.observe(canvas)
  fit()
  return Object.assign(()=>{
    clearTimeout(timer)
    clearTimeout(retry)
    target=undefined
    resize.disconnect()
    theme.disconnect()
    system.removeEventListener('change',refresh)
    cancelAnimationFrame(frame)
    panel.inert=true
    effect(panel,'collaboration',[{opacity:1},{opacity:0}],180,springClose,()=>panel.remove())
  },{update,take:()=>queued.splice(0)})
}
