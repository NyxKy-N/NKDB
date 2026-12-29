import {allows,effect,stopEffect} from './surface-effect'
import {springClose} from './container-motion'
import {confirmAction} from './dialog-motion'
import {reactElement,classNames,nativeRef,mount as mountRoot,Fragment} from './react-ui'
import type {Translate} from './projects'
import {evaluate,type EvaluateSemantics,type Expression,type Relation} from './algebra-engine'
import tourStyle from './algebra-tour.css?inline'

type Labels=Record<string,{sym:string,label:string}>
const pageSize=6

function detail(item:Expression,t:Translate){
  const opt=(base:string)=>item.cond?.trim()?base+' · '+item.cond.trim():base+' · '+t('natural (common columns)','naturale (colonne comuni)','自然匹配（同名列）')
  switch(item.kind){
    case 'relation':return item.name||t('Name the relation','Dai un nome alla relazione','请填写关系名')
    case 'select':return t('Filter rows','Filtra righe','筛选行')+' · '+item.pred
    case 'project':return t('Choose columns','Scegli colonne','选择列')+' · '+item.cols
    case 'join':return t('Join matching rows','Unisci righe corrispondenti','连接匹配行')+' · '+item.cond
    case 'njoin':return t('Join on common columns','Unisci sulle colonne comuni','按同名列自然连接')
    case 'ljoin':return opt(t('Keep all left rows','Conserva tutte le righe a sinistra','保留左表全部行'))
    case 'rjoin':return opt(t('Keep all right rows','Conserva tutte le righe a destra','保留右表全部行'))
    case 'fjoin':return opt(t('Keep all rows from both sides','Conserva tutte le righe di entrambi i lati','保留两侧全部行'))
    case 'lsemi':return opt(t('Keep left rows with a match','Conserva le righe a sinistra con corrispondenza','保留左表中存在匹配的行'))
    case 'rsemi':return opt(t('Keep right rows with a match','Conserva le righe a destra con corrispondenza','保留右表中存在匹配的行'))
    case 'anti':return opt(t('Keep left rows with no match','Conserva le righe a sinistra senza corrispondenza','保留左表中无匹配的行'))
    case 'product':return t('Pair every row','Combina tutte le righe','列出所有行对')
    case 'union':return t('Keep rows from either side','Conserva le righe di entrambi gli insiemi','保留任一侧存在的行')
    case 'intersect':return t('Keep rows in both sets','Conserva le righe comuni','保留两侧共有的行')
    case 'diff':return t('Keep left-only rows','Conserva le righe solo a sinistra','保留仅左侧存在的行')
    case 'division':return t('Match every divisor row','Trova le corrispondenze con ogni riga del divisore','匹配除数中的每一行')
    case 'rename':return t('Rename relation or columns','Rinomina relazione o colonne','重命名关系或列')+' · '+item.map
    case 'group':return [t('Summarize groups','Riepiloga gruppi','按组汇总'),item.groupBy,item.aggs].filter(Boolean).join(' · ')
    case 'sort':return t('Order rows','Ordina righe','按列排序')+(item.cols?.trim()?' · '+item.cols.trim():'')
    case 'distinct':return t('Eliminate duplicate rows','Elimina righe duplicate','去除重复行')
    default:return ''
  }
}

// Only generate practice rows on an explicit request. No edits to the model.
function template(steps:Expression[]){
  const tables=new Map<string,Record<string,unknown>[]>()
  for(const node of steps){
    if(node.kind!=='relation'||!node.name.trim())continue
    const names=node.cols.split(',').map(s=>s.trim()).filter(Boolean)
    const rows=[0,1,2].map(i=>Object.fromEntries(names.map(name=>{
      const sample:Record<string,unknown[]>={sname:['Ada','Luca','Mei'],dept:['CS','Math','CS'],
        score:node.name==='Enrolls'?[96,85,97]:[81,95,84],cid:['DB','Math','DB']}
      return [name,Object.hasOwn(sample,name)?sample[name][i]:i+1]
    })))
    tables.set(node.name.trim(),rows)
  }
  return JSON.stringify(Object.fromEntries(tables),null,2)
}

export function algebraTour(root:HTMLElement,tree:()=>Expression,kinds:Labels,t:Translate){
  const toolbar=root.querySelector<HTMLElement>('.tool-bar')!
  const start=document.createElement('button')
  start.type='button'
  start.className='btn btn--sm'
  start.dataset.tour='start'
  const title=()=>t('Walk through tree','Esplora albero','分步看查询树')
  start.dataset.i18nSkip=''
  start.textContent=title()
  start.setAttribute('aria-expanded','false')
  toolbar.append(start)
  const controls=document.createElement('section')
  controls.dataset.i18nSkip=''
  controls.className='nk-tour'
  controls.hidden=true
  controls.ariaLabel=start.textContent
  const style=document.createElement('style')
  style.textContent=tourStyle
  root.append(style,controls)
  // Controls inside the lesson must not trigger canvas commands.
  for(const el of [start,controls])el.addEventListener('click',e=>e.stopPropagation())
  const marker=document.createElement('div')
  marker.ariaHidden='true'
  marker.className='nk-tour-marker'
  let timer=0,index=0,steps:Expression[]=[],running=false
  let page=0,speed=1,editing=false,source='',draft='',error=''
  let semantics:EvaluateSemantics='set'
  let current:Expression|undefined,results:Map<Expression,Relation>|undefined
  function button(id:string,name:string,run:()=>void,disabled=false,primary=false){
    return reactElement('button',{'data-tour':id,type:'button',disabled,
      className:classNames(['btn','btn--sm',primary?'btn--primary':'']),ref:nativeRef({events:{onClick:run}})},name)
  }
  function toggleSemantics(){
    semantics=semantics==='set'?'bag':'set'
    error=''
    if(!editing&&source){
      try{
        results=evaluate(tree(),source,t,{semantics})
        page=0
      }catch(e){
        error=e instanceof Error?e.message:String(e)
      }
    }
    paint()
  }
  function semanticsButton(){
    const bag=semantics==='bag'
    return reactElement('button',{
      'data-tour':'semantics',
      type:'button',
      'aria-pressed':bag?'true':'false',
      title:t(
        'Switch between Set (deduplicates every step) and Bag (preserves duplicates until δ Distinct)',
        'Alterna tra Insieme (deduplica ogni passo) e Multinsieme (mantiene duplicati fino a δ Distinti)',
        '切换集合语义（每步自动去重）与包语义（保留重复行，由 δ 去重消除）'
      ),
      className:classNames(['btn','btn--sm']),ref:nativeRef({events:{
      onClick:toggleSemantics}})
    },bag?t('Mode: Bag','Modalità: Bag','包语义'):t('Mode: Set','Modalità: Set','集合语义'))
  }
  const flows=new Set<HTMLElement>()
  function clearFlows(){
    for(const dot of flows){stopEffect(dot);dot.remove()}
    flows.clear()
  }
  function inputs(node:HTMLElement,item:Expression){
    clearFlows()
    if(!allows('teaching')||!allows('edges')||!item.children.length)return
    const px=node.offsetLeft+node.offsetWidth/2,py=node.offsetTop+node.offsetHeight
    for(const child of item.children){
      const input=root.querySelector<HTMLElement>('#raNodes [data-node="'+CSS.escape(child.id)+'"]')
      if(!input)continue
      const x=input.offsetLeft+input.offsetWidth/2,y=input.offsetTop,mid=(py+y)/2
      const dot=document.createElement('i')
      dot.className='nk-tour-flow'
      dot.ariaHidden='true'
      dot.style.cssText='position:absolute;left:0;top:0;width:7px;height:7px;background:var(--accent);border-radius:50%;pointer-events:none;z-index:18'
      dot.style.offsetPath='path("M'+x+' '+y+' C'+x+' '+mid+' '+px+' '+mid+' '+px+' '+py+'")'
      if(!dot.style.offsetPath)continue
      root.querySelector('#raWorld')!.append(dot)
      flows.add(dot)
      effect(dot,'edges',[{offsetDistance:'0%',opacity:.2},{offsetDistance:'50%',opacity:1},{offsetDistance:'100%',opacity:.6}],260,'ease-in-out',()=>{
        flows.delete(dot);dot.remove()
      })
    }
  }
  let leaving=false
  function close(immediate=false){
    if(controls.hidden||leaving&&!immediate)return
    const focused=controls.contains(document.activeElement)
    leaving=true
    clearFlows()
    controls.inert=true
    running=false
    clearTimeout(timer)
    start.setAttribute('aria-expanded','false')
    steps=[];editing=false;draft='';results=undefined
    window.nkMotion?.cancel(controls)
    window.nkMotion?.cancel(marker)
    const remove=()=>{
      leaving=false
      controls.hidden=true
      marker.remove()
      mountRoot(null,controls)
      if(focused)start.focus({preventScroll:true})
    }
    if(immediate||!allows('teaching')){
      stopEffect(marker);stopEffect(controls);remove();return
    }
    marker.className='nk-tour-marker-out'
    effect(marker,'teaching',[{opacity:1},{opacity:0,scale:'.93'}],155,springClose)
    effect(controls,'teaching',[{opacity:1},{opacity:0,translate:'0 8px',scale:'.96'}],155,springClose,remove)
  }
  function load(){
    error=''
    try{
      results=evaluate(tree(),draft,t,{semantics})
      source=draft
      editing=false
      show(0)
    }catch(e){
      error=e instanceof Error?e.message:String(e)
      paint()
    }
  }
  function input(){
    const names=[...new Set(steps.filter(n=>n.kind==='relation').map(n=>n.name.trim()))]
    return reactElement('div',{className:'qt-entry'},[
      reactElement('label',{htmlFor:'qt-rows'},t('Paste JSON rows','Incolla righe JSON','粘贴 JSON 数据')+' · '+names.join(', ')),
      reactElement('textarea',{id:'qt-rows',spellCheck:false,autoComplete:'off',autocapitalize:'off',
        placeholder:'{"Orders":[{"id":1,"price":12}]}',maxLength:500000,ref:nativeRef({value:draft,events:{
        onInput:(e:Event)=>{draft=(e.target as HTMLTextAreaElement).value}}})}),
      reactElement('small',null,t('Only in this tab. Rows are neither saved nor shared.','Solo in questa scheda. Le righe non vengono salvate né condivise.','仅在当前页面使用，数据不会保存或共享。')),
      error?reactElement('div',{className:'qt-error',role:'alert'},error):null,
      reactElement('div',{className:'qt-actions'},[
        button('run',t('Run','Esegui','运行'),load,false,true),
        semanticsButton(),
        button('example',t('Fill sample rows','Inserisci dati di esempio','填入示例数据'),async()=>{
          if(draft.trim()&&!await confirmAction(t,t('Replace the input rows?','Sostituire le righe inserite?','替换已输入的数据？')))return
          draft=template(steps);error='';paint()
        },!names.length||steps.some(n=>n.kind==='relation'&&(!n.name.trim()||!n.cols.trim()))),
        button('cancel',t('Cancel','Annulla','取消'),()=>{editing=false;draft='';show(index)})
      ])
    ])
  }
  function table(result:Relation){
    const {rows,columns,join,pushdown,distinct}=result
    const last=Math.max(0,Math.ceil(rows.length/pageSize)-1)
    const headings=columns.map(c=>c.src&&columns.some(other=>other!==c&&other.name===c.name)?c.src+'.'+c.name:c.name)
    const start=page*pageSize
    const duplicates=(r:Relation)=>r.rows.length-new Set(r.rows.map(row=>JSON.stringify(row))).size
    const inputs=steps[index].children.map(child=>results?.get(child)).filter((r):r is Relation=>!!r)
    const changes=inputs.map(duplicates).join(' / ')
    const modeTag=semantics==='bag'?t('Bag','Bag','包语义'):t('Set','Set','集合语义')
    return reactElement('div',{className:'qt-result',key:index},[
      reactElement('div',{className:'qt-summary'},[
        reactElement('strong',null,index===steps.length-1?t('Result','Risultato','最终结果'):t('Intermediate result','Risultato intermedio','中间结果')),
        reactElement('span',null,rows.length+' '+t('rows','righe','行')+' · '+columns.length+' '+t('columns','colonne','列')+' · '+modeTag),
        last?reactElement('div',{className:'qt-pages'},[
          button('prev-rows',t('Previous','Indietro','上一页'),()=>{page--;paint()},!page),
          reactElement('span',null,(page+1)+' / '+(last+1)),
          button('next-rows',t('More','Altre','下一页'),()=>{page++;paint()},page===last)
        ]):null
      ]),
      semantics==='bag'?reactElement('small',{className:'qt-distinct'},t('Duplicate rows','Righe duplicate','重复行数')+' · '+(changes?changes+' → ':'')+duplicates(result)):null,
      reactElement('div',{className:'qt-scroll',tabIndex:'0'},[
        reactElement('table',null,[
          reactElement('thead',null,[reactElement('tr',null,headings.map(c=>reactElement('th',{scope:'col'},c)))]),
          reactElement('tbody',null,rows.slice(start,start+pageSize).map(row=>reactElement('tr',null,row.map(v=>
            reactElement('td',{className:v===null?'qt-null':''},v===null?'NULL':String(v))))))
        ]),
        !rows.length?reactElement('small',null,t('Empty relation','Relazione vuota','空关系')):
          !columns.length?reactElement('small',null,t('One empty tuple','Una tupla vuota','一个空元组')):null
      ]),
      distinct?reactElement('small',{className:'qt-distinct'},distinct.removed>0
        ?t('Distinct δ removed '+distinct.removed+' duplicate row(s) ('+distinct.before+' → '+distinct.after+')',
          'Distinti δ ha rimosso '+distinct.removed+' righe duplicate ('+distinct.before+' → '+distinct.after+')',
          '去重 δ 移除了 '+distinct.removed+' 条重复行（'+distinct.before+' → '+distinct.after+'）')
        :semantics==='set'
          ?t('No duplicates removed (Set mode already deduplicates; switch to Bag mode to observe δ)',
            'Nessun duplicato rimosso (la modalità Set deduplica già; passa a Bag per osservare δ)',
            '未移除重复行（集合语义已自动去重，切换到包语义可观察 δ 去重效果）')
          :t('No duplicate rows in input ('+distinct.before+' unique)',
            'Nessuna riga duplicata in ingresso ('+distinct.before+' uniche)',
            '输入无重复行（共 '+distinct.before+' 行唯一）')):null,
      join?reactElement('small',null,t('Nested loop pairs','Coppie con ciclo annidato','嵌套循环候选行对')+' '+join.pairs+
        ' · '+t('Hash lookups','Ricerche hash','哈希查找')+' '+join.probes+
        ' · '+t('Matches','Corrispondenze','匹配行')+' '+join.matches):null,
      pushdown?reactElement('div',{className:'qt-comparison'},[
        reactElement('strong',null,pushdown.left?t('Filter the left input first','Filtra prima a sinistra','先筛选左表'):
          t('Filter the right input first','Filtra prima a destra','先筛选右表')),
        reactElement('span',null,t('Total input rows before filtering','Righe in ingresso senza filtro','原计划输入总行数')+' '+pushdown.before+' · '+
          t('With filter pushed down','Con filtro anticipato','筛选下推后')+' '+pushdown.after+' · '+
          t('Same result verified','Stesso risultato verificato','已验证结果相同'))
      ]):null
    ])
  }
  function paint(){
    const item=steps[index],last=index===steps.length-1
    const result=results?.get(item)
    const label=(index+1)+' / '+steps.length+'   '+kinds[item.kind].sym+'   '+detail(item,t)
    const dataLabel=t('Input data','Dati di input','输入数据')
    mountRoot(reactElement(Fragment,null,[
      reactElement('div',{className:'qt-header'},[
        reactElement('output',{'aria-live':'polite'},label),
        button('close',t('Close','Chiudi','关闭'),()=>close())
      ]),
      editing?input():[error?reactElement('div',{className:'qt-error',role:'alert'},error):null,result?table(result):null],
      editing?null:reactElement('div',{className:'qt-actions'},[
        button('back',t('Back','Indietro','上一步'),()=>show(index-1),index===0),
        button('play',running?t('Pause','Pausa','暂停'):last?t('Replay','Ripeti','重播'):t('Play','Avvia','播放'),
          ()=>{running=!running;show(last?0:index)},steps.length===1,true),
        button('next',t('Next','Avanti','下一步'),()=>show(index+1),last),
        reactElement('select',{'aria-label':t('Speed','Velocità','速度'),disabled:steps.length===1,ref:nativeRef({value:String(speed),events:{
          onChange:(e:Event)=>{speed=Number((e.target as HTMLSelectElement).value);show(index)}}})},
        [.5,1,1.5,2].map(s=>reactElement('option',{value:String(s)},s+'×'))),
        semanticsButton(),
        button('data',dataLabel,()=>{
          running=false;clearTimeout(timer);editing=true;error='';draft=source
          paint();controls.querySelector('textarea')?.focus()
        }),
        result&&!last?button('final',t('Result','Risultato','最终结果'),()=>{running=false;show(steps.length-1)}):null
      ])
    ]),controls)
  }
  function show(n:number){
    clearTimeout(timer)
    if(!root.isConnected||!steps.length||document.hidden)return close()
    index=Math.min(Math.max(0,n),steps.length-1)
    page=0
    const item=steps[index],def=kinds[item.kind]
    const node=root.querySelector<HTMLElement>('#raNodes [data-node="'+CSS.escape(item.id)+'"]')
    if(!node||!def)return close()
    marker.style.left=node.style.left
    marker.style.top=node.style.top
    marker.style.width=node.offsetWidth+'px'
    marker.style.height=node.offsetHeight+'px'
    root.querySelector('#raWorld')!.append(marker)
    window.nkMotion?.enter(marker,'lesson')
    inputs(node,item)
    if(index===steps.length-1)running=false
    paint()
    const result=controls.querySelector<HTMLElement>('.qt-result')
    if(result)window.nkMotion?.enter(result,'row')
    if(running)timer=window.setTimeout(()=>show(index+1),1800/speed)
  }
  function reset(){
    close(true)
    if(current!==tree()){current=tree();source=''}
    start.disabled=tree().kind==='slot'
  }
  start.onclick=()=>{
    if(!controls.hidden&&!leaving)return close()
    leaving=false
    stopEffect(controls);stopEffect(marker)
    marker.className='nk-tour-marker'
    controls.inert=false
    const visit=(node:Expression)=>{for(const child of node.children)visit(child);if(node.kind!=='slot')steps.push(node)}
    visit(tree())
    controls.hidden=false
    start.setAttribute('aria-expanded','true')
    show(0)
    window.nkMotion?.enter(controls,'lesson')
  }
  const abort=new AbortController()
  window.addEventListener('ddb:lang',()=>{
    controls.ariaLabel=start.textContent=title()
    if(!controls.hidden&&!leaving){error='';paint()}
  },{signal:abort.signal})
  for(const name of ['hashchange','pagehide'])window.addEventListener(name,()=>close(true),{signal:abort.signal})
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden&&running){running=false;clearTimeout(timer);paint()}
  },{signal:abort.signal})
  root.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!controls.hidden){e.preventDefault();close()}
  },{signal:abort.signal})
  root.addEventListener('pointerdown',e=>{if((e.target as Element).closest('#raCanvas'))close()},{signal:abort.signal})
  return {reset,destroy(){close(true);abort.abort();controls.remove();start.remove();style.remove()}}
}
