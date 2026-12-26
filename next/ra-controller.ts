import {windowValues} from './query-window'
import {estimatePlan,equivalentByRules,explain} from './query-plan'
import {fromSql,toSql} from './query-bridge'
import {formatAlgebra,parseAlgebra} from './algebra-text'
import {column,predicate} from './algebra-predicate'
import {beforeTree} from './tool-feedback'
import {savedModels} from './saved-models'
import {cardView} from './card-view'
import {editorLifetime} from './editor-lifetime'
import {bindPinch} from './card-pinch'
import {bindCards} from './card-pointer'
import {validation,expression} from './editor-feedback'
import {render} from 'vue'
import {algebraTour} from './algebra-tour'
import {optimizeAlgebra,evaluate,compileArithmetic,inferSchema,list as parseList,parseAggregate,parseProjectionItem,parseSortSpecs,renameRule,suggestEquivalences,traceColumnLineage,type ColumnLineage,type Expression} from './algebra-engine'
import {bindEditorKeys} from './keymap'
import {openAnnotationsDialog,openViewsDialog,normalizeAnnotations,normalizeSavedViews,type ToolAnnotation,type ToolViewBookmark} from './tool-annotations'
import {cardEdges,type CardPath} from './card-edges'
import {editorPending,editorHistory} from './editor-pending'
import {exportRaSvg,svgToPngBlob,downloadBlob} from './vector-export'
export {}
declare const __EXAM__:boolean
type XY={x:number,y:number}
type View=XY&{s:number}
type Table={id:string,name:string,attrs:{id:string,name:string,_type?:string,pk?:boolean,fk?:boolean}[]}
type Source={tool:'translater',id:string,name:string,type?:string,pk?:boolean,fk?:boolean}
type Expr=Omit<Expression,'children'>&{sources?:Source[],children:Expr[],ox:number,oy:number,bx?:number,by?:number,x?:number,y?:number}
type Model={name:string,root:Expr,version:number,annotations?:ToolAnnotation[],savedViews?:ToolViewBookmark[]}
type Snapshot={model:Model,view:View}
type State=Snapshot&{sel:string|null,tab:string}
type Kinds=Record<string,{sym:string,label:string,arity:number,ph?:string,prop?:string,rel?:boolean}>
type History={resume?(key:string,normalize?:(model:unknown)=>unknown):void,canUndo():boolean,canRedo():boolean,undo():boolean,redo():boolean,push():void,reset():void}
type Issue={level:string,msg:string,target?:string}
type Branch={n:Expr,ox:number,oy:number}
type Surface={view():void,destroy():void}
type Adapter={
 root:HTMLElement,cancelDrag(id:string):void,view():View,follow(view:View):void,read():Model,
 snapshot():Snapshot,write(value:Model):void,restore(value:Snapshot):void,busy():boolean
}
declare const WS:{id:string,t:(en:string,it:string,zh:string)=>string,beginModel(k:string,m:Model):void}
declare const DDB:{
 registerTool:(k:string,tool:{title:string,mount:(root:HTMLElement)=>()=>void})=>void
 util:{uid(k:string):string,esc(s:string):string,fmtAgo(t:number):string,clamp(n:number,a:number,b:number):number,
 closest(el:EventTarget|null,selector:string):HTMLElement|null,inField(e:KeyboardEvent):boolean}
 ui:{confirm(opts:{title:string,message:string,okLabel:string,danger:boolean}):Promise<boolean>,toast(s:string,type?:string):void,switchPanel?(panels:HTMLElement[],active:HTMLElement):void,
 prompt(opts:{title:string,label:string,value:string}):Promise<string|null>,
 modal(opts:{title:string,body:string,wide:boolean,onMount(el:HTMLElement,close:()=>void):void,actions?:unknown[]}):HTMLElement}
 createHistory(opts:{get():Model,set(value:Model):void,onChange():void,limit:number}):History
 store:{save(k:string,n:string,m:Model):boolean,list(k:string):{name:string,savedAt:number}[],load(k:string,n:string):Snapshot|null,remove(k:string,n:string):void}
 io:{pickFile(a:string):Promise<{name:string,text:string}|null>,download(n:string,t:string,m:string,feedback?:boolean):void,copy(t:string):Promise<boolean>}
 room:{initial(k:string):{tables?:Table[]}|null,lease(id:string):boolean,active:boolean,guest:boolean,change(k:string):void,history(k:string):History|null,attach(k:string,a:Adapter):void}
 draft:{clear(k:string):void,save(k:string,s:Snapshot):void,load(k:string):Snapshot|null}
 sqlUnlocked():boolean
}
declare const nkFields:{
 findNode(n:Expr,id:string,parent?:Expr):{node:Expr}|null,
 operation(state:State,kind:string|null,id:string|null,create:(k:string)=>Expr,kinds:Kinds):boolean|string
}
type LayoutRefs={
  act_redo:HTMLButtonElement
  act_undo:HTMLButtonElement
  raCanvas:HTMLElement
  raCheckCnt:HTMLElement
  raEdges:SVGElement
  raHint:HTMLElement
  raNodes:HTMLElement
  raOutline:HTMLElement
  raTabChecks:HTMLElement
  raTabExpr:HTMLElement
  raTabInsp:HTMLElement
  raWorld:HTMLElement
  raZoom:HTMLElement
  tab_checks:HTMLButtonElement
  tab_expr:HTMLButtonElement
  tab_insp:HTMLButtonElement
}
declare const nkLayout:(root:HTMLElement,k:string,full:boolean)=>LayoutRefs
declare const nkMap:(canvas:HTMLElement,world:HTMLElement,state:State,apply:()=>void,fit:()=>void,k:string)=>ReturnType<typeof import('./minimap').minimap>
declare const nkEdges:typeof import('./edges').mountEdges
declare const nkCardCanvas:(canvas:HTMLElement,nodes:HTMLElement,view:()=>View)=>Surface
declare const nkSize:{card(el:HTMLElement):{w:number,h:number}}
declare const nkInspector:{ra(host:HTMLElement,n:Expr|undefined,k:Kinds,text?:string,names?:string[]|null):void}
declare const nkNodes:{cards(el:HTMLElement,rows:unknown[]):Map<string,HTMLElement>,algebra(n:Expr,def:Kinds[string],lines:{t:string,dim?:boolean}[],names:string[]|null,t?:typeof WS.t):unknown}
declare const nkTools:{algebra(el:HTMLElement,rows:{id:string,depth:number,text:string}[],selected:string|null,t:typeof WS.t):void}
declare const nkModels:{ra(m:unknown,empty:()=>Model,uid:(k:string)=>string,mkNode:(k:string)=>Expr,kinds:Kinds):Model}
declare const nkExport:{json(io:typeof DDB.io,name:string,m:Model):void}
declare const nkCommands:{ra(action:string,el:HTMLElement,services:Record<string,unknown>):unknown}

;(()=>{

  function slug(s:string) { return String(s).replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, '-'); }

  const util = DDB.util;
  const ui = DDB.ui;

  /* ---------------- 操作符定义 ---------------- */
  const KINDS:Kinds = {
    ...(__EXAM__?{}:{fixpoint:{sym:'μ',label:'递归',arity:1,prop:'map',ph:'seq(n);ALL'},unit:{sym:'ι',label:'单位关系',arity:0}}),
    relation: { sym: '▤', label: '关系', arity: 0, rel: true },
    select: { sym: 'σ', label: '选择', arity: 1, prop: 'pred', ph: 'age > 20' },
    project: { sym: 'π', label: '投影', arity: 1, prop: 'cols', ph: 'name, dept' },
    rename: { sym: 'ρ', label: '重命名', arity: 1, prop: 'map', ph: 'S(sid, sname)' },
    join: { sym: '⋈', label: '连接', arity: 2, prop: 'cond', ph: 'S.sid = E.sid' },
    njoin: { sym: '⋈', label: '自然连接', arity: 2 },
    ljoin: { sym: '⟕', label: '左外连接', arity: 2, prop: 'cond', ph: 'S.sid = E.sid' },
    rjoin: { sym: '⟖', label: '右外连接', arity: 2, prop: 'cond', ph: 'S.sid = E.sid' },
    fjoin: { sym: '⟗', label: '全外连接', arity: 2, prop: 'cond', ph: 'S.sid = E.sid' },
    lsemi: { sym: '⋉', label: '左半连接', arity: 2, prop: 'cond', ph: 'S.sid = E.sid' },
    rsemi: { sym: '⋊', label: '右半连接', arity: 2, prop: 'cond', ph: 'S.sid = E.sid' },
    anti: { sym: '▷', label: '反连接', arity: 2, prop: 'cond', ph: 'S.sid = E.sid' },
    product: { sym: '×', label: '笛卡尔积', arity: 2 },
    union: { sym: '∪', label: '并', arity: 2 },
    intersect: { sym: '∩', label: '交', arity: 2 },
    diff: { sym: '−', label: '差', arity: 2 },
    group: { sym: 'γ', label: '分组聚合', arity: 1 },
    division: { sym: '÷', label: '除', arity: 2 },
    sort: { sym: 'τ', label: '排序', arity: 1, prop: 'cols', ph: 'score DESC, sname ASC' },
    distinct: { sym: 'δ', label: '去重', arity: 1 },
    slot: { sym: '＋', label: '占位符', arity: 0 }
  };

  const KIND_LABELS:Record<string,[string,string,string]> = {
    relation: ['Relation','Relazione','关系'],
    select: ['Select','Selezione','选择'],
    project: ['Project','Proiezione','投影'],
    fixpoint:['Fixed point','Punto fisso','递归不动点'],unit:['Unit','Unità','单位关系'],
    rename: ['Rename','Rinomina','重命名'],
    join: ['Join','Join','连接'],
    njoin: ['Natural join','Join naturale','自然连接'],
    ljoin: ['Left outer join','Left outer join','左外连接'],
    rjoin: ['Right outer join','Right outer join','右外连接'],
    fjoin: ['Full outer join','Full outer join','全外连接'],
    lsemi: ['Left semi-join','Semi-join sinistro','左半连接'],
    rsemi: ['Right semi-join','Semi-join destro','右半连接'],
    anti: ['Anti-join','Anti-join','反连接'],
    product: ['Cartesian product','Prodotto cartesiano','笛卡尔积'],
    union: ['Union','Unione','并'],
    intersect: ['Intersection','Intersezione','交'],
    diff: ['Difference','Differenza','差'],
    group: ['Aggregate','Aggregazione','分组聚合'],
    division: ['Division','Divisione','除'],
    sort: ['Sort','Ordinamento','排序'],
    distinct: ['Distinct','Distinti','去重'],
    slot: ['Placeholder','Segnaposto','占位符']
  };
  function kindLabel(kind:string){
    const pair = KIND_LABELS[kind];
    return pair ? WS.t(pair[0], pair[1], pair[2]) : (KINDS[kind]?.label || kind);
  }
  function localizedKinds():Kinds{
    const out:Kinds = {};
    for(const k of Object.keys(KINDS)) out[k] = { ...KINDS[k], label: kindLabel(k) };
    return out;
  }

  function uid(p?:string) { return util.uid(p || 'n'); }

  function mkNode(kind:string):Expr {
    const def = KINDS[kind];
    const n:Expr = {
      id: uid('ra'), kind: kind, name: '', cols: '', pred: '', map: '',
      cond: '', groupBy: '', aggs: '', children: [], ox: 0, oy: 0
    };
    if (kind === 'relation') { n.name = ''; n.cols = ''; }
    for (let i = 0; i < def.arity; i++) n.children.push(mkNode('slot'));
    return n;
  }

  function emptyModel() {
    return { version: 1, name: 'Untitled expression', root: mkNode('slot') };
  }

  /* 选课系统示例：
     π_{sname, dept} ( σ_{Enrolls.score > 90} ( Student ⋈_{Student.sid = Enrolls.sid} Enrolls ) ) */
  function sampleModel() {
      if(__EXAM__)return emptyModel();
    const student = mkNode('relation');
    student.name = 'Student'; student.cols = 'sid, sname, dept, score';
    const enroll = mkNode('relation');
    enroll.name = 'Enrolls'; enroll.cols = 'sid, cid, score';
    const join = mkNode('join');
    join.cond = 'Student.sid = Enrolls.sid';
    join.children = [student, enroll];
    const sel = mkNode('select');
    sel.pred = 'Enrolls.score > 90';
    sel.children = [join];
    const proj = mkNode('project');
    proj.cols = 'sname, dept';
    proj.children = [sel];
    return { version: 1, name: '选课系统 · 查询示例', root: proj };
  }

  /* ---------------- 工具函数 ---------------- */
  function findNode(n:Expr,id:string,parent?:Expr) {return nkFields.findNode(n,id,parent)}

  function everyNode(n:Expr,fn:(n:Expr)=>void) {
    if (!n) return;
    fn(n);
    n.children.forEach(function (c) { everyNode(c, fn); });
  }

  /* 输出字段推断 */
  function schemaOf(n:Expr, depth=0):{name:string,src:string}[]|null {
      if(__EXAM__)return null;
    return inferSchema(n, depth || 0);
  }

  function schemaNames(n:Expr) {
      if(__EXAM__)return null;
    const s = schemaOf(n);
    if (!s) return null;
    const counts = new Map<string,number>();
    for (const c of s) counts.set(c.name, (counts.get(c.name) || 0) + 1);
    return s.map(function (x) {
      return x.src && (counts.get(x.name) || 0) > 1 ? x.src + '.' + x.name : x.name;
    });
  }

  /* 关系代数表达式文本：与 formatAlgebra(..., 'unicode') 保持单一事实来源 */
  function exprOf(n:Expr,unnamed='未命名表'):string {
      if(__EXAM__)return '';
    return formatAlgebra(n,'unicode',unnamed);
  }

  /* ---------------- mount ---------------- */
  function mount(root:HTMLElement) {
    const events=new AbortController()
    function listen<K extends keyof HTMLElementEventMap>(name:K,handler:(event:HTMLElementEventMap[K])=>void){
      root.addEventListener(name,handler,{signal:events.signal})
    }

    const state:State = {
      model: emptyModel(),
      sel: null,
      tab: 'insp',
      view: { x: 60, y: 30, s: 1 }
    };
    let mountedCards=new Map<string,HTMLElement>()
    let geo:Record<string,{w:number,h:number}>=Object.create(null);

    const history = DDB.createHistory({
      get: function () { return state.model; },
      set: function (s) {
        state.model = s;
        state.sel = null;
        refresh();
      },
      limit: 120,
      onChange: function () { updateToolbar(); }
    });

    /* 草稿：刷新后保留当前表达式 */
    function isEmptyModel(m:Model) { return !m || !m.root || m.root.kind === 'slot'; }
    const drafts=editorPending(()=>DDB.room.guest,()=>{
      if(isEmptyModel(state.model))return DDB.draft.clear('ra')
      return DDB.draft.save('ra',{model:state.model,view:state.view})
    },()=>state.view)
    function saveDraft(){
      DDB.room.change('ra')
      if(DDB.room.active)updateToolbar()
      drafts.schedule()
    }
    function loadDraft() {
      const d = DDB.draft.load('ra');
      if (!d || !d.model || !d.model.root) return false;
      state.model = normalize(d.model);
      if (d.view && typeof d.view.x === 'number') {
        state.view = { x: d.view.x, y: d.view.y, s: util.clamp(d.view.s || 1, 0.25, 2.2) };
      }
      return !isEmptyModel(state.model);
    }

    const viewRefs=nkLayout(root,'ra',true);
    let exportSvgBtn:HTMLButtonElement|undefined,exportPngBtn:HTMLButtonElement|undefined,commentsBtn:HTMLButtonElement|undefined,viewsBtn:HTMLButtonElement|undefined
    {
      const filePop=root.querySelector('.dd-file-pop')
      if(filePop&&!filePop.querySelector('[data-act="comments"]')){
        commentsBtn=document.createElement('button')
        commentsBtn.type='button'
        commentsBtn.className='btn btn--sm'
        commentsBtn.dataset.act='comments'
        commentsBtn.dataset.i18nSkip=''
        commentsBtn.textContent=WS.t('Comments','Commenti','评论')
        viewsBtn=document.createElement('button')
        viewsBtn.type='button'
        viewsBtn.className='btn btn--sm'
        viewsBtn.dataset.act='saved-views'
        viewsBtn.dataset.i18nSkip=''
        viewsBtn.textContent=WS.t('Saved views','Viste salvate','保存视角')
        filePop.append(commentsBtn,viewsBtn)
      }
      const jsonBtn=filePop?.querySelector('[data-act="export-json"]')
      if(filePop&&!filePop.querySelector('[data-act="export-svg"]')){
        exportSvgBtn=document.createElement('button')
        exportSvgBtn.type='button'
        exportSvgBtn.className='btn btn--sm'
        exportSvgBtn.dataset.act='export-svg'
        exportSvgBtn.dataset.i18nSkip=''
        exportSvgBtn.textContent=WS.t('Export SVG','Esporta SVG','导出 SVG')
        exportPngBtn=document.createElement('button')
        exportPngBtn.type='button'
        exportPngBtn.className='btn btn--sm'
        exportPngBtn.dataset.act='export-png'
        exportPngBtn.dataset.i18nSkip=''
        exportPngBtn.textContent=WS.t('Export PNG','Esporta PNG','导出 PNG')
        if(jsonBtn)jsonBtn.after(exportSvgBtn,exportPngBtn)
        else filePop.append(exportSvgBtn,exportPngBtn)
      }
    }
    let syncExtLabels:(()=>void)|undefined
    if(!__EXAM__){
      const extDetails=document.createElement('details')
      extDetails.className='nk-ra-ext-ops'
      const extSum=document.createElement('summary')
      const extGrid=document.createElement('div')
      extGrid.className='nk-ra-ext-grid'
      const extDefs:[string,string,string,string,string][]=[
        ['njoin','⋈','Natural join','Join naturale','自然连接'],
        ['ljoin','⟕','Left outer','Left outer','左外连接'],
        ['rjoin','⟖','Right outer','Right outer','右外连接'],
        ['fjoin','⟗','Full outer','Full outer','全外连接'],
        ['lsemi','⋉','Left semi','Semi-join sx','左半连接'],
        ['rsemi','⋊','Right semi','Semi-join dx','右半连接'],
        ['anti','▷','Anti join','Anti-join','反连接'],
        ['sort','τ','Sort','Ordina','排序'],
        ['distinct','δ','Distinct','Elimina duplicati','去重']
      ]
      const extBtns:{b:HTMLButtonElement,sym:string,en:string,it:string,zh:string,txt:Text}[]=[]
      for(const [kind,sym,en,it,zh] of extDefs){
        const b=document.createElement('button')
        b.type='button'
        b.className='btn btn--sm'
        b.dataset.act='add-op'
        b.dataset.kind=kind
        const wrap=document.createElement('span')
        wrap.dataset.i18nSkip=''
        const opSpan=document.createElement('span')
        opSpan.className='nk-operator'
        opSpan.textContent=sym
        const txt=document.createTextNode('')
        wrap.append(opSpan,txt)
        b.append(wrap)
        extGrid.append(b)
        extBtns.push({b,sym,en,it,zh,txt})
      }
      extDetails.append(extSum,extGrid)
      root.querySelector('.ra-ops')?.after(extDetails)
      const catalog=document.createElement('details')
      const label=document.createElement('summary')
      catalog.append(label)
      extDetails.after(catalog)
      syncExtLabels=()=>{
        extSum.textContent=WS.t('Extended operators','Operatori estesi','扩展算子')
        label.textContent=WS.t('Tables from translatER','Tabelle da translatER','来自 translatER 的表')
        for(const item of extBtns){
          const name=WS.t(item.en,item.it,item.zh)
          item.b.title=item.sym+' '+name
          item.txt.textContent=' '+name
        }
        const legend=root.querySelector<HTMLElement>('.canvas-legend')
        if(legend){
          legend.textContent=WS.t(
            'σ Select · π Project · ρ Rename · ⋈ Join/Natural · ⟕⟖⟗ Outer · ⋉⋊ Semi · ▷ Anti · × Product · ∪∩− Set · γ Agg · ÷ Div · τ Sort · δ Distinct',
            'σ Selezione · π Proiezione · ρ Rinomina · ⋈ Join/Naturale · ⟕⟖⟗ Esterni · ⋉⋊ Semi · ▷ Anti · × Prodotto · ∪∩− Insiemi · γ Agg · ÷ Div · τ Ordina · δ Distinti',
            'σ 选择 · π 投影 · ρ 重命名 · ⋈ 连接/自然 · ⟕⟖⟗ 外连接 · ⋉⋊ 半连接 · ▷ 反连接 · × 积 · ∪∩− 集合 · γ 聚合 · ÷ 除 · τ 排序 · δ 去重'
          )
        }
        if(catalog.open)populate()
      }
      syncExtLabels()
      function tables(){
        if(DDB.room.guest)return []
        const data=DDB.room.active?DDB.room.initial('translater'):DDB.draft.load('translater') as unknown as {tables?:Table[]}|null
        return Array.isArray(data?.tables)?data.tables.filter(t=>t?.id&&t.name&&Array.isArray(t.attrs)&&t.attrs.length&&t.attrs.every(f=>f?.id&&f.name&&!f.name.includes(','))):[]
      }
      function populate(){
        catalog.replaceChildren(label)
        const rows=tables()
        if(!rows.length){
          const hint=document.createElement('p')
          hint.textContent=WS.t('No available tables','Nessuna tabella disponibile','没有可用的表')
          catalog.append(hint)
        }
        for(const table of rows){
          const button=document.createElement('button')
          button.type='button'
          button.className='btn btn--sm'
          const cols=table.attrs.map(f=>f.name).join(', ')
          button.textContent=table.name+' ('+cols+')'
          button.title=table.attrs.map(f=>[f.name,f._type,f.pk?'PK':'',f.fk?'FK':''].filter(Boolean).join(' ')).join('\n')
          button.onclick=async()=>{
            const rootNode=state.model.root
            const n=state.sel?findNode(rootNode,state.sel)?.node:rootNode
            if(!n||!['slot','relation'].includes(n.kind)){
              ui.toast(WS.t('Select a placeholder or base table','Seleziona un segnaposto o una tabella','请选择占位符或基表'),'warn')
              return
            }
            const before=JSON.stringify(n)
            if(n.kind==='relation'&&!await DDB.ui.confirm({
              title:WS.t('Replace base table?','Sostituire la tabella?','替换基表？'),
              message:n.name+' ('+n.cols+') → '+button.textContent,okLabel:WS.t('Replace','Sostituisci','替换'),danger:false
            }))return
            if(events.signal.aborted||findNode(state.model.root,n.id)?.node!==n||before!==JSON.stringify(n))return
            if(!tables().some(t=>t.id===table.id&&JSON.stringify(t)===JSON.stringify(table))){
              populate();ui.toast(WS.t('Review changed tables','Controlla le tabelle modificate','请重新检查已更改的表'),'warn');return
            }
            n.kind='relation';n.name=table.name;n.cols=cols
            n.sources=[{tool:'translater',id:table.id,name:table.name},...table.attrs.map((f):Source=>({
              tool:'translater',id:f.id,name:f.name,type:f._type||'',pk:!!f.pk,fk:!!f.fk
            }))]
            state.sel=n.id;pushNow();refresh();scrollSelectedIntoView()
          }
          catalog.append(button)
        }
      }
      catalog.addEventListener('toggle',()=>{if(catalog.open)populate()},{signal:events.signal})
    }

    const canvasEl = viewRefs.raCanvas;
    const worldEl = viewRefs.raWorld;
    const nodesEl = viewRefs.raNodes;
    const tour=__EXAM__?undefined:algebraTour(root,()=>state.model.root,KINDS,WS.t)
    const edgesEl = viewRefs.raEdges;

    /* ---------- 历史 ---------- */
    const steps=editorHistory(()=>history.push())
    function pushNow(){steps.commit();saveDraft()}
    function schedulePush(){steps.schedule()}
    function moveHistory(op:'undo'|'redo'){
      const shared=DDB.room.history('ra')
      if(shared){shared[op]();updateToolbar();return}
      steps.finish()
      history[op]()
    }
    function undo(){moveHistory('undo')}
    function redo(){moveHistory('redo')}

    /* ---------- 视图 ---------- */
    let camera:ReturnType<typeof cardView>|undefined
    const cards = nkCardCanvas?.(canvasEl,nodesEl,()=>camera?.visible()??state.view);
    const raster = nkEdges?.(canvasEl,edgesEl,()=>camera?.visible()??state.view);
    const updateMap = nkMap(canvasEl,worldEl,state,applyView,fitView,'ra');
    const paintConnections=cardEdges(edgesEl,raster,updateMap)
    camera=cardView(worldEl,viewRefs.raZoom,()=>state.view,2.2,()=>{
      raster?.view()
      cards?.view()
      updateMap()
    },events.signal,()=>nodesEl.childElementCount>100)
    function applyView(){camera!.applyView()}
    function zoomAt(x:number,y:number,factor:number){camera!.zoomAt(x,y,factor)}
    function fitView() {
      const b = bounds();
      if (!b) return;
      const pad = 70;
      const cw = canvasEl.clientWidth, ch = canvasEl.clientHeight;
      if (!cw || !ch) return;
      const s = util.clamp(Math.min((cw - pad * 2) / b.w, (ch - pad * 2) / b.h), 0.3, 1.35);
      state.view.s = s;
      state.view.x = (cw - b.w * s) / 2 - b.x * s;
      state.view.y = (ch - b.h * s) / 2 - b.y * s;
      camera!.applyView(255);
    }
    function bounds() {
      const all:Expr[] = [];
      everyNode(state.model.root, function (n) { all.push(n); });
      const placed = all.filter((n):n is Expr & XY=>typeof n.x==='number' && typeof n.y==='number');
      if (!placed.length) return null;
      let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
      placed.forEach(function (n) {
        const g = geo[n.id] || { w: 160, h: 60 };
        x1 = Math.min(x1, n.x); y1 = Math.min(y1, n.y);
        x2 = Math.max(x2, n.x + g.w); y2 = Math.max(y2, n.y + g.h);
      });
      return { x: x1, y: y1, w: Math.max(1, x2 - x1), h: Math.max(1, y2 - y1) };
    }

    /* ---------- 布局 ---------- */
    const V_GAP = 82, H_GAP = 30;
    function relayout() {
      const rootNode = state.model.root;
      if (!rootNode) return;
      // 自底向上计算子树宽度
      const widths:Record<string,number> = Object.create(null);
      function measureW(n:Expr):number {
        const g = geo[n.id] || { w: 170 };
        if (!n.children.length) { widths[n.id] = g.w; return g.w; }
        let total = 0;
        n.children.forEach(function (c, i) {
          total += measureW(c) + (i ? H_GAP : 0);
        });
        widths[n.id] = Math.max(g.w, total);
        return widths[n.id];
      }
      measureW(rootNode);
      let maxY = 0;
      function place(n:Expr, left:number, top:number) {
        const g = geo[n.id] || { w: 170, h: 60 };
        const w = widths[n.id];
        n.bx = left + (w - g.w) / 2;
        n.by = top;
        n.x = n.bx + (n.ox || 0);
        n.y = n.by + (n.oy || 0);
        maxY = Math.max(maxY, top + g.h);
        if (!n.children.length) return;
        let childLeft = left;
        const totalKids = n.children.reduce(function (s, c) { return s + widths[c.id]; }, 0) + H_GAP * (n.children.length - 1);
        childLeft = left + (w - totalKids) / 2;
        n.children.forEach(function (c) {
          place(c, childLeft, top + g.h + V_GAP);
          childLeft += widths[c.id] + H_GAP;
        });
      }
      place(rootNode, 0, 0);
      return maxY;
    }

    /* ---------- 节点渲染 ---------- */
    function infoLines(n:Expr) {
      const out:{t:string,dim?:boolean}[]=[];
      if (n.kind === 'relation') {
        if (!n.name) out.push({ t: WS.t('(Unnamed base table)','(Tabella di base senza nome)','（未命名基表）'), dim: true });
        else out.push({ t: n.name });
        if (n.cols) out.push({ t: '(' + n.cols + ')', dim: true });
      } else if (n.kind === 'select') {
        out.push({ t: n.pred ? 'σ.cond = ' + n.pred : 'σ.cond = ？', dim: !n.pred });
      } else if (n.kind === 'project') {
        out.push({ t: n.cols ? 'π.cols = ' + n.cols : 'π.cols = ？', dim: !n.cols });
      } else if (n.kind === 'fixpoint'){out.push({t:n.map,dim:false})} else if (n.kind === 'rename') {
        out.push({ t: n.map ? 'ρ.map = ' + n.map : 'ρ.map = ？', dim: !n.map });
      } else if (n.kind === 'join') {
        out.push({ t: n.cond ? '⋈.cond = ' + n.cond : '⋈.cond = ？', dim: !n.cond });
      } else if (n.kind === 'njoin') {
        out.push({ t: WS.t('Natural join (common columns)','Join naturale (colonne comuni)','自然连接（同名列）'), dim: true });
      } else if (['ljoin','rjoin','fjoin','lsemi','rsemi','anti'].includes(n.kind)) {
        const sym=(KINDS[n.kind]||KINDS.join).sym;
        out.push({ t: n.cond ? sym + '.cond = ' + n.cond : sym + ' (' + WS.t('natural','naturale','自然') + ')', dim: !n.cond });
      } else if (n.kind === 'sort') {
        out.push({ t: n.cols ? 'τ.order = ' + n.cols : 'τ.order = ？', dim: !n.cols });
      } else if (n.kind === 'distinct') {
        out.push({ t: WS.t('Eliminate duplicates','Elimina duplicati','去除重复行'), dim: true });
      } else if (n.kind === 'group') {
        out.push({ t: n.groupBy ? 'γ.groupBy = ' + n.groupBy : 'γ.groupBy = ？', dim: !n.groupBy });
        out.push({ t: n.aggs ? 'γ.aggs = ' + n.aggs : 'γ.aggs = ？', dim: !n.aggs });
      }
      return out;
    }

    let activeLineage:{col:string,lineage:ColumnLineage}|null=null
    let equivOpen=false
    function applyLineageHighlight(){
      const hitIds=activeLineage?new Set(activeLineage.lineage.nodeIds):null
      for(const [id,el] of mountedCards){
        const hit=!!hitIds?.has(id)
        el.classList.toggle('nk-lineage-hit',hit)
        el.style.outline=hit?'2px solid var(--accent)':''
        el.style.outlineOffset=hit?'3px':''
        el.style.opacity=hitIds&&!hit?'0.42':''
      }
    }
    function toggleLineage(colName:string){
      if(__EXAM__)return
      if(activeLineage&&activeLineage.col===colName){
        activeLineage=null
      }else{
        activeLineage={col:colName,lineage:traceColumnLineage(state.model.root,colName)}
      }
      applyLineageHighlight()
      renderExpr()
      renderInspector()
    }

    function renderNodes() {
      // 空模型（根就是一个占位符）时用画布中央的提示代替节点，避免重复占位
      const emptyRoot = !state.model.root || state.model.root.kind === 'slot';
      const list:Expr[]=[];
      if (!emptyRoot) everyNode(state.model.root, function (n) { list.push(n); });
      const defs=localizedKinds()
      mountedCards=nkNodes.cards(nodesEl,list.map(n=>{
        const names = __EXAM__?null:schemaNames(n);
        return nkNodes.algebra(n,defs[n.kind]||defs.slot,n.kind==='slot'?[]:infoLines(n),names,WS.t);
      }));

      geo=Object.create(null);
      for(const [id,el] of mountedCards)geo[id]=nkSize.card(el)
      if(!emptyRoot)relayout()
      for(const n of list){
        const el=mountedCards.get(n.id)
        if(!el)continue
        el.style.left=n.x+'px'
        el.style.top=n.y+'px'
        el.classList.toggle('selected',state.sel===n.id)
      }
      if(activeLineage){
        activeLineage={col:activeLineage.col,lineage:traceColumnLineage(state.model.root,activeLineage.col)}
      }
      applyLineageHighlight()
      const hint = viewRefs.raHint;
      if (hint) hint.style.display = emptyRoot ? '' : 'none';
    }

    function renderEdges(offsets?:Map<string,XY>) {
      const parts:CardPath[]=[];
      function walk(n:Expr) {
        if (!n || !n.children.length || n.x===undefined || n.y===undefined) return;
        const gp = geo[n.id] || { w: 170, h: 60 };
        const px = n.x + gp.w / 2+(offsets?.get(n.id)?.x||0), py = n.y + gp.h+(offsets?.get(n.id)?.y||0);
        n.children.forEach(function (c) {
          if(c.x===undefined || c.y===undefined)return;
          const gc = geo[c.id] || { w: 170, h: 60 };
          const cx = c.x + gc.w / 2+(offsets?.get(c.id)?.x||0), cy = c.y+(offsets?.get(c.id)?.y||0);
          const mid = (py + cy) / 2;
          parts.push({role:c.kind==='slot'?'slot':'algebra',
            d:'M'+px+','+py+' C'+px+','+mid+' '+cx+','+mid+' '+cx+','+cy})
          walk(c);
        });
      }
      walk(state.model.root);
      paintConnections(parts)
    }

    /* ---------- 大纲 ---------- */
    function renderOutline() {
      const box = viewRefs.raOutline;
      if (!box) return;
      const rows:{id:string,depth:number,text:string}[]=[];
      function walk(n:Expr,depth:number) {
        const def = KINDS[n.kind] || KINDS.slot;
        let label = kindLabel(n.kind);
        if (n.kind === 'relation') label = n.name || WS.t('(Unnamed)','(Senza nome)','（未命名）');
        else if (n.kind === 'select') label = n.pred || '…';
        else if (n.kind === 'project') label = n.cols || '…';
        else if (n.kind === 'fixpoint') label=n.map;
        else if (n.kind === 'rename') label = n.map || '…';
        else if (n.kind === 'join') label = n.cond || '…';
        else if (n.kind === 'njoin') label = WS.t('Natural','Naturale','自然连接');
        else if (['ljoin','rjoin','fjoin','lsemi','rsemi','anti'].includes(n.kind)) label = n.cond || WS.t('Natural','Naturale','自然');
        else if (n.kind === 'sort') label = n.cols || '…';
        else if (n.kind === 'distinct') label = WS.t('Distinct','Distinti','去重');
        else if (n.kind === 'group') label = n.groupBy || n.aggs || '…';
        rows.push({id:n.id,depth,text:def.sym+' '+label});
        n.children.forEach(child=>walk(child,depth+1))
      }
      if (state.model.root) walk(state.model.root, 0);
      return nkTools.algebra(box,rows,state.sel,WS.t);

    }

    /* ---------- 属性面板 ---------- */

    function renderInspector() {const host=viewRefs.raTabInsp;
        if(!host)return;
        host.querySelectorAll('[data-ra-ext-param]').forEach(el=>el.remove())
        const selected=state.sel ? findNode(state.model.root,state.sel):null;
        const defs=localizedKinds();
        if(__EXAM__)return nkInspector.ra(host,selected?.node,defs);
        nkInspector.ra(host,selected?.node,defs, selected?undefined:exprOf(state.model.root,WS.t('Unnamed base table','Tabella di base senza nome','未命名表')),selected?schemaNames(selected.node):undefined);
        const node=selected?.node
        if(node&&['ljoin','rjoin','fjoin','lsemi','rsemi','anti','sort'].includes(node.kind)){
          const def=defs[node.kind]
          const isSort=node.kind==='sort'
          const sec=document.createElement('div')
          sec.className='insp-section'
          sec.dataset.raExtParam=''
          const title=document.createElement('div')
          title.className='insp-title'
          title.textContent=def.sym+' '+(isSort
            ?WS.t('Sort keys τ','Chiavi di ordinamento τ','排序键 τ')
            :WS.t('Join condition (optional)','Condizione di join (opzionale)','连接条件（可选，留空按同名列自然连接）'))
          const wrap=document.createElement('label')
          wrap.className='field'
          const lab=document.createElement('span')
          lab.textContent=isSort
            ?WS.t('Columns (col [ASC|DESC], …)','Colonne (col [ASC|DESC], …)','排序列（col [ASC|DESC]，逗号分隔）')
            :WS.t('Condition expression','Espressione della condizione','条件表达式')
          const inp=document.createElement('input')
          inp.type='text'
          inp.setAttribute('data-bind',isSort?'cols':'cond')
          inp.value=isSort?(node.cols||''):(node.cond||'')
          inp.placeholder=def.ph||''
          wrap.append(lab,inp)
          sec.append(title,wrap)
          const sections=host.querySelectorAll('.insp-section')
          if(sections[1]){
            sections[1].replaceWith(sec)
          }else{
            host.querySelector('.insp')?.append(sec)
          }
        }
        // Make output column chips interactive for column lineage tracing.
        const selectedSchema=node?schemaOf(node):null
        const rootSchema=schemaOf(state.model.root)
        const rootCounts=new Map<string,number>()
        for(const c of rootSchema||[])rootCounts.set(c.name,(rootCounts.get(c.name)||0)+1)
        const chips=host.querySelectorAll<HTMLElement>('.ra-cols span')
        chips.forEach((chip,i)=>{
          const displayCol=chip.textContent?.trim()||''
          if(!displayCol||displayCol==='…')return
          const meta=selectedSchema?.[i]
          const qualified=meta?.src?meta.src+'.'+meta.name:''
          const traceCol=displayCol.includes('.')
            ?displayCol
            :(qualified&&(rootCounts.get(meta!.name)||0)>1&&rootSchema?.some(r=>r.src===meta!.src&&r.name===meta!.name)?qualified:displayCol)
          chip.style.cursor='pointer'
          chip.title=WS.t('Click to trace column lineage','Fai clic per tracciare la provenienza della colonna','点击高亮该列的血缘路径')
          if(activeLineage?.col===traceCol){
            chip.style.outline='2px solid var(--accent)'
            chip.style.fontWeight='600'
          }
          chip.onclick=e=>{e.stopPropagation();toggleLineage(traceCol)}
        })
    }

    /* ---------- 检查 ---------- */
    function checks() {
      if(__EXAM__)return [] as Issue[];
      const list:Issue[]=[];
      (function walk(n:Expr) {
        if (!n) return;
        if (n.kind === 'slot') {
          list.push({ level: 'err', msg: WS.t('Unfilled placeholder: expression is incomplete.','Segnaposto vuoto: espressione incompleta.','存在未填充的占位符，表达式不完整。'), target: n.id });
          return;
        }
        if (n.kind === 'relation') {
          if (!n.name) list.push({ level: 'err', msg: WS.t('Base table is missing a name.','La tabella di base non ha nome.','基表缺少表名。'), target: n.id });
          if (!parseList(n.cols).length) list.push({ level: 'err', msg: WS.t('Base table "'+(n.name || 'Unnamed')+'" has no columns.','La tabella "'+(n.name || 'Senza nome')+'" non ha colonne.','基表「' + (n.name || '未命名') + '」缺少字段列表。'), target: n.id });
        }
        if (n.kind === 'select' && !String(n.pred || '').trim()) list.push({ level: 'err', msg: WS.t('σ Select is missing a condition.','σ Selezione senza condizione.','σ 选择缺少条件。'), target: n.id });
        if (n.kind === 'project' && !parseList(n.cols).length) list.push({ level: 'err', msg: WS.t('π Project is missing columns.','π Proiezione senza colonne.','π 投影缺少字段。'), target: n.id });
        if (n.kind === 'sort' && !parseList(n.cols).length) list.push({ level: 'err', msg: WS.t('τ Sort is missing sort columns.','τ Ordinamento senza colonne.','τ 排序缺少排序字段。'), target: n.id });
        if (n.kind === 'rename' && !String(n.map || '').trim()) list.push({ level: 'warn', msg: WS.t('ρ Rename is missing a rule.','ρ Rinomina senza regola.','ρ 重命名缺少规则。'), target: n.id });
        if (n.kind === 'join' && !String(n.cond || '').trim()) list.push({ level: 'err', msg: WS.t('⋈ Join is missing a condition.','⋈ Join senza condizione.','⋈ 连接缺少连接条件。'), target: n.id });
        if (n.kind === 'group') {
          if (!String(n.aggs || '').trim()) list.push({ level: 'err', msg: WS.t('γ Aggregate is missing aggregate functions.','γ Aggregazione senza funzioni aggregate.','γ 聚合缺少聚合函数。'), target: n.id });
        }
        n.children.forEach(walk);
      })(state.model.root);

      (function walk2(n:Expr) {
        if (!n || n.kind === 'slot') return;
        const kids = n.children.filter(function (c) { return c.kind !== 'slot'; });
        const problem=(msg:string)=>list.push({level:'err',msg,target:n.id})
        const duplicates=(names:string[])=>new Set(names).size!==names.length
        if(n.kind==='relation'&&duplicates(parseList(n.cols)))
          problem(WS.t('Duplicate base column','Colonna di base duplicata','基表列重复'))
        const left=kids[0]?schemaOf(kids[0]):null,right=kids[1]?schemaOf(kids[1]):null
        if(left){
          try{
            const resolve=(name:string)=>column(left,name,WS.t)
            if(n.kind==='select'&&n.pred?.trim())predicate(n.pred,left,WS.t)
            if((n.kind==='join'||['ljoin','rjoin','fjoin','lsemi','rsemi','anti'].includes(n.kind))&&right&&n.cond?.trim())predicate(n.cond,left.concat(right),WS.t)
            if(n.kind==='njoin'&&right){
              const shared=left.filter(lc=>right.some(rc=>rc.name===lc.name))
              if(!shared.length)list.push({level:'info',msg:WS.t('Natural join has no common columns (acts as Cartesian product)','Join naturale senza colonne comuni (equivale al prodotto cartesiano)','自然连接没有同名列（将退化为笛卡尔积）'),target:n.id})
            }
            if(['ljoin','rjoin','fjoin','lsemi','rsemi','anti'].includes(n.kind)&&right&&!n.cond?.trim()){
              const shared=left.filter(lc=>right.some(rc=>rc.name===lc.name))
              if(!shared.length){
                const def=KINDS[n.kind]
                list.push({
                  level:'warn',
                  msg:WS.t(
                    def.sym+' '+kindLabel(n.kind)+' has no condition and no common columns between inputs (result will degenerate; specify a join condition or align column names).',
                    def.sym+' '+kindLabel(n.kind)+' non ha condizione né colonne comuni tra gli operandi (il risultato degenera; specifica una condizione di join o allinea i nomi delle colonne).',
                    def.sym+' '+kindLabel(n.kind)+' 未填写条件且两侧无同名列（自然匹配会退化，请补充连接条件或统一关联列名）。'
                  ),
                  target:n.id
                })
              }
            }
            if(n.kind==='project'){
              const items=parseList(n.cols).map(parseProjectionItem)
              const outNames=new Set<string>()
              const aliasOk=/^[\p{L}_][\p{L}\d_]*$/u
              for(const item of items){
                try{
                  if(item.computed){
                    if(!item.alias||!aliasOk.test(item.alias))problem(WS.t('Computed projection requires AS alias','La proiezione calcolata richiede AS alias','计算投影需要 AS 别名')+' · '+item.raw)
                    if(/\bOVER\s*\(/i.test(item.expr))windowValues(item.expr,[],resolve)
                    else compileArithmetic(item.expr,left,WS.t)
                    if(item.alias){
                      if(outNames.has(item.alias))problem(WS.t('Duplicate column','Colonna duplicata','重复列'))
                      outNames.add(item.alias)
                    }
                  }else{
                    const idx=resolve(item.simpleRef!)
                    const key=item.alias||(left[idx].src?left[idx].src+'.'+left[idx].name:left[idx].name)
                    if(outNames.has(key))problem(WS.t('Duplicate column','Colonna duplicata','重复列'))
                    outNames.add(key)
                  }
                }catch(error){problem(error instanceof Error?error.message:String(error))}
              }
            }
            if(n.kind==='group'){
              const byIndices:number[]=[]
              for(const g of parseList(n.groupBy)){
                try{byIndices.push(resolve(g))}catch(error){problem(error instanceof Error?error.message:String(error))}
              }
              if(new Set(byIndices).size!==byIndices.length)
                problem(WS.t('Duplicate column','Colonna duplicata','重复列'))
              const groupedNames=new Set(byIndices.map(i=>left[i].name))
              const aggNames=new Set<string>()
              for(const rawAgg of parseList(n.aggs)){
                try{
                  const parsed=parseAggregate(rawAgg,left,WS.t)
                  if(groupedNames.has(parsed.name)||aggNames.has(parsed.name)){
                    problem(WS.t('Duplicate aggregate output name (use AS alias)','Nome di output duplicato nell’aggregazione (usa AS alias)','聚合输出列名冲突，请使用唯一的 AS 别名')+' · '+parsed.name)
                  }else{
                    aggNames.add(parsed.name)
                  }
                }catch(error){problem(error instanceof Error?error.message:String(error))}
              }
            }
            if(n.kind==='sort'&&n.cols?.trim()){
              const specs=parseSortSpecs(n.cols)
              if(!specs)problem(WS.t('Check sort specification (col [ASC|DESC])','Controlla ordinamento (col [ASC|DESC])','请检查排序格式（列名 [ASC|DESC]）'))
              else for(const s of specs)resolve(s.col)
            }
            if(n.kind==='rename'&&n.map){
              const rule=renameRule(n.map)
              const names=rule?.names??left.map(c=>c.name)
              if(!rule||names.length!==left.length||duplicates(names))
                problem(WS.t('Check the new column names','Verifica i nuovi nomi delle colonne','请检查新列名'))
            }
            if(right&&n.kind==='division'){
              const indices=right.map(c=>resolve(c.name))
              if(new Set(indices).size!==indices.length)
                problem(WS.t('Duplicate divisor column','Colonna duplicata nel divisore','除数的列重复'))
            }
            if(right&&['union','intersect','diff'].includes(n.kind)&&left.length!==right.length)
              problem(WS.t('Set operands have different column counts','Numero di colonne diverso negli operandi','集合运算列数不一致')+' · '+left.length+' / '+right.length)
          }catch(error){problem(error instanceof Error?error.message:String(error))}
        }
        if (n.kind === 'join') {
          const cond = String(n.cond || '');
          if (cond && cond.indexOf('=') < 0 && cond.indexOf('>') < 0 && cond.indexOf('<') < 0) {
            list.push({ level: 'info', msg: WS.t('⋈ Join condition does not look like a comparison; please verify.','La condizione di ⋈ join non sembra un confronto; verifica.','⋈ 连接条件看起来不像比较运算，请确认。'), target: n.id });
          }
        }
        n.children.forEach(walk2);
      })(state.model.root);

      if (!list.length) list.push({ level: 'ok', msg: WS.t('Expression is complete with no issues found.','Espressione completa, nessun problema rilevato.','表达式完整，没有发现问题。') });
      return list;
    }

    let issues:Issue[]=[]
    function renderChecks() {
      if(__EXAM__)return;
      const box = viewRefs.raTabChecks;
      const cnt = viewRefs.raCheckCnt;
      if (!box) return;
      const list = checks();
      const errs = list.filter(function (c) { return c.level === 'err'; }).length;
      const warns = list.filter(function (c) { return c.level === 'warn'; }).length;
      if (cnt) cnt.textContent = errs ? String(errs) : (warns ? String(warns) : '');
      issues=list
      validation(box,list,WS.t,true)
    }

    /* ---------- 表达式输出 ---------- */
    function unlock(){
      if(__EXAM__)return;
      if(!DDB.sqlUnlocked())setTab('insp');
      renderExpr();
    }
    if(!__EXAM__)window.addEventListener('ddb:sql-unlock',unlock,{signal:events.signal});
    let pendingText:{value:string,source:string}|undefined
    function editExpression(){
      if(__EXAM__||!DDB.sqlUnlocked())return
      const source=JSON.stringify(state.model.root)
      const originals:Expr[]=[]
      everyNode(state.model.root,n=>{if(n.kind==='relation')originals.push(n)})
      const title=WS.t('Edit expression','Modifica espressione','编辑表达式')
      ui.modal({title,wide:false,
        body:'<textarea rows="5" maxlength="12000" spellcheck="false" style="width:100%" data-ra-input></textarea><pre class="code" aria-live="polite" style="white-space:pre-wrap;overflow-wrap:anywhere" data-ra-preview></pre><button type="button" class="btn btn--primary" data-ra-apply></button>',
        onMount(panel,close){
          const input=panel.querySelector<HTMLTextAreaElement>('[data-ra-input]')!
          const preview=panel.querySelector<HTMLElement>('[data-ra-preview]')!
          const apply=panel.querySelector<HTMLButtonElement>('[data-ra-apply]')!
          input.setAttribute('aria-label',title)
          input.placeholder='π Name (σ Age > 18 (STUDENT))'
          input.value=pendingText?.source===source?pendingText.value:state.model.root.kind==='slot'?'':exprOf(state.model.root)
          apply.textContent=WS.t('Replace tree','Sostituisci albero','替换表达式树')
          let candidate:Expr|undefined
          const update=()=>{
            pendingText={source,value:input.value}
            apply.disabled=true
            candidate=undefined
            try{
              const tree=parseAlgebra(input.value,mkNode,originals)
              const empty=new Set<string>()
              everyNode(tree,n=>{if(n.kind==='relation'&&!n.cols)empty.add(n.name)})
              preview.textContent=exprOf(tree)+(empty.size?'\n'+WS.t('Set columns manually','Specifica le colonne manualmente','需手动填写字段')+' · '+[...empty].join(', '):'')
              candidate=tree
              apply.disabled=exprOf(tree)===exprOf(state.model.root)
            }catch(error){
              preview.textContent=WS.t('Check position','Verifica posizione','检查字符位置')+' · '+(error instanceof Error?error.message:'?')
            }
          }
          const tools=document.createElement('div')
          const mode=document.createElement('select')
          mode.setAttribute('aria-label','SQL semantics')
          mode.add(new Option('Bag','bag'))
          mode.add(new Option('Set','set'))
          const sample=document.createElement('textarea')
          sample.rows=2
          sample.placeholder='{"R":[{"id":1},{"id":1},{"id":null}]}'
          sample.maxLength=100000
          sample.setAttribute('aria-label',WS.t('Comparison data','Dati di confronto','对比样本'))
          const stats=document.createElement('textarea')
          stats.rows=2
          stats.maxLength=16000
          stats.placeholder='{"R":{"rows":10000,"indexes":["id"],"distinct":{"id":10000}}}'
          stats.setAttribute('aria-label',WS.t('Estimated rows and indexes','Righe e indici stimati','估算行数与索引'))
          const config=document.createElement('details')
          const heading=document.createElement('summary')
          heading.textContent=stats.getAttribute('aria-label')
          config.append(heading,stats)
          tools.append(mode,sample,config)
          const optimize=document.createElement('button')
          optimize.type='button'
          optimize.textContent=WS.t('Optimize preview','Ottimizza anteprima','优化预览')
          optimize.onclick=()=>{
            try{
              const before=parseAlgebra(input.value,mkNode,originals)
              const metadata=JSON.parse(stats.value.trim()||'{}')
              const cost=(n:Expression)=>estimatePlan(n,metadata).cost
              const plan=optimizeAlgebra(before,cost)
              if(sample.value.trim()){
                for(const semantics of ['bag','set'] as const){
                  const rows=(n:Expression)=>{
                    const r=evaluate(n,sample.value,WS.t,{semantics}).get(n)!
                    return JSON.stringify([r.columns.map(c=>c.name),(n.kind==='sort'?r.rows.map(row=>JSON.stringify(row)):r.rows.map(row=>JSON.stringify(row)).sort())])
                  }
                  if(rows(before)!==rows(plan.tree))throw Error('Result mismatch: '+semantics)
                }
              }
              if(plan.steps.length){
                input.value=formatAlgebra(plan.tree,'unicode')
                update()
              }
              preview.textContent=WS.t('Estimated cost','Costo stimato','估算代价')+' '+cost(before)+' → '+cost(plan.tree)+'\n'+(plan.steps.join(' → ')||'—')+'\n'+explain(estimatePlan(plan.tree,metadata))
            }catch(e){preview.textContent=String(e)}
          }
          const trace=document.createElement('button')
          trace.type='button'
          trace.dataset.raTrace=''
          trace.textContent=WS.t('Show steps','Mostra passaggi','查看执行步骤')
          trace.onclick=()=>{
            try{
              const tree=parseAlgebra(input.value,mkNode,originals)
              const results=evaluate(tree,sample.value,WS.t,{semantics:mode.value==='bag'?'bag':'set'})
              const lines:string[]=[]
              let count=0
              for(const [node,result] of results){
                if(count===80){lines.push('…');break}
                const caption=node.name||KINDS[node.kind]?.sym||node.kind
                lines.push(++count+'. '+caption+' · '+result.rows.length+' '+WS.t('rows','righe','行'))
                lines.push(result.columns.map(col=>col.name).join(' | ').slice(0,240))
                for(const row of result.rows.slice(0,3))lines.push(JSON.stringify(row).slice(0,240))
                if(result.rows.length>3)lines.push('…')
              }
              preview.textContent=lines.join('\n')
            }catch(e){preview.textContent=String(e)}
          }
          sample.addEventListener('input',update)
          mode.addEventListener('change',update)
          tools.append(optimize,trace)
          for(const label of ['SQL → RA','RA → SQL','≡ ?']){
            const b=document.createElement('button')
            b.type='button';b.textContent=label
            b.onclick=()=>{
              try{
                if(label==='SQL → RA'){
                  const text=fromSql(input.value)
                  parseAlgebra(text,mkNode,originals)
                  mode.value='bag'
                  input.value=text
                  update()
                }else{
                  const tree=parseAlgebra(input.value,mkNode,originals)
                  if(label==='≡ ?'&&equivalentByRules(tree,state.model.root,mode.value==='bag')){
                    preview.textContent=WS.t('Equivalent by normalization','Equivalenti per normalizzazione','规范化规则证明等价')
                    return
                  }
                  if(label==='≡ ?'&&sample.value.trim()){
                    const compare=(n:Expression)=>{
                      const relation=evaluate(n,sample.value,WS.t,{semantics:mode.value==='bag'?'bag':'set'}).get(n)!
                      return JSON.stringify([relation.columns.map(c=>c.name),(n.kind==='sort'?relation.rows.map(r=>JSON.stringify(r)):relation.rows.map(r=>JSON.stringify(r)).sort())])
                    }
                    preview.textContent=compare(tree)===compare(state.model.root)?
                      WS.t('Same result on this sample only','Stesso risultato solo sul campione','仅当前样本结果相同'):
                      WS.t('Different results','Risultati diversi','结果不同')
                    return
                  }
                  preview.textContent=label==='RA → SQL'?toSql(tree,mode.value==='bag'):
                      WS.t('Equivalence unknown','Equivalenza non determinata','无法确定等价性')
                }
              }catch(e){preview.textContent=String(e)}
            }
            tools.append(b)
          }
          input.after(tools)
          input.oninput=update
          apply.onclick=()=>{
            if(!candidate||events.signal.aborted||!DDB.sqlUnlocked())return
            if(JSON.stringify(state.model.root)!==source){
              preview.textContent=WS.t('Tree changed. Reopen this editor.','Albero modificato. Riapri il pannello.','表达式树已更改，请重新打开。')
              apply.disabled=true
              return
            }
            state.model.root=candidate
            state.sel=null
            pendingText=undefined
            pushNow();refresh();fitView();close()
          }
          update()
          input.focus()
        }
      })
    }
    function renderExpr() {
      if(__EXAM__)return;
      if(!DDB.sqlUnlocked()){const host=viewRefs.raTabExpr;if(host)render(null,host);return;}
      const box = viewRefs.raTabExpr;
      if (!box) return;
      const txt = exprOf(state.model.root,WS.t('Unnamed base table','Tabella di base senza nome','未命名表'));
      const schema = schemaNames(state.model.root);
      expression(box,txt,schema,WS.t)
      // Make output column chips interactive to trace & highlight column lineage on the canvas.
      for(const chip of box.querySelectorAll<HTMLElement>('.ra-cols span')){
        const col=chip.textContent?.trim()||''
        if(!col)continue
        chip.style.cursor='pointer'
        chip.title=WS.t('Click to trace column lineage','Fai clic per tracciare la provenienza della colonna','点击追踪并高亮该列的血缘路径')
        if(activeLineage?.col===col){
          chip.style.outline='2px solid var(--accent)'
          chip.style.fontWeight='600'
        }
        chip.onclick=e=>{e.stopPropagation();toggleLineage(col)}
      }
      const insp=box.querySelector<HTMLElement>('.insp')
      box.querySelectorAll('[data-ra-lineage],[data-ra-equiv]').forEach(el=>el.remove())
      if(insp&&activeLineage){
        const lin=activeLineage.lineage
        const linBox=document.createElement('div')
        linBox.className='insp-section'
        linBox.dataset.raLineage=''
        const head=document.createElement('div')
        head.className='insp-title'
        head.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:8px'
        const hText=document.createElement('span')
        hText.textContent=WS.t('Column lineage','Provenienza colonna','列血缘路径')+' · '+lin.targetColumn
        const clearBtn=document.createElement('button')
        clearBtn.type='button'
        clearBtn.className='btn btn--sm'
        clearBtn.textContent=WS.t('Clear','Cancella','清除高亮')
        clearBtn.onclick=()=>{activeLineage=null;applyLineageHighlight();renderExpr();renderInspector()}
        head.append(hText,clearBtn)
        const lines:string[]=[]
        if(lin.origins.length){
          lines.push(WS.t('Origins','Origini','来源基表')+': '+lin.origins.map(o=>o.table+'.'+o.column).join(', '))
        }
        if(lin.renames.length){
          lines.push(WS.t('Renames','Ridenominazioni','重命名点')+': '+lin.renames.map(r=>r.from+' → '+r.to).join('; '))
        }
        if(lin.aggregationSources.length){
          lines.push(WS.t('Aggregations','Aggregazioni','聚合来源')+': '+lin.aggregationSources.map(a=>a.expr).join('; '))
        }
        if(lin.projectionDrops.length){
          lines.push(WS.t('Dropped at','Rimossa in','投影丢弃')+': '+lin.projectionDrops.map(d=>d.reason).join('; '))
        }
        if(lin.steps.length){
          lines.push(WS.t('Path','Percorso','经过算子')+': '+lin.steps.map(s=>(KINDS[s.kind]?.sym||s.kind)+(s.columnOut?'('+s.columnOut+')':'')).join(' ← '))
        }
        const pre=document.createElement('pre')
        pre.className='code'
        pre.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere'
        pre.textContent=lines.join('\n')||WS.t('No origin found','Nessuna origine trovata','未找到来源')
        linBox.append(head,pre)
        insp.children[1]?.after(linBox)
      }
      if(insp){
        const originalTree=JSON.stringify(state.model.root)
        const suggestions=suggestEquivalences(state.model.root)
        const eqDet=document.createElement('details')
        eqDet.className='insp-section'
        eqDet.dataset.raEquiv=''
        eqDet.open=equivOpen
        eqDet.ontoggle=()=>{equivOpen=eqDet.open}
        const eqSum=document.createElement('summary')
        eqSum.className='insp-title'
        eqSum.style.cursor='pointer'
        eqSum.textContent=WS.t('Conditional rewrites · check NULL and duplicates','Riscritture · verifica NULL e duplicati','条件改写 · 请核对 NULL 和重复行')+' ('+suggestions.length+')'
        const eqBody=document.createElement('div')
        eqBody.style.cssText='display:grid;gap:10px;margin-top:8px'
        if(!suggestions.length){
          const empty=document.createElement('div')
          empty.className='hint'
          empty.textContent=WS.t('No safe rewrite rules apply to this tree.','Nessuna riscrittura sicura applicabile a questo albero.','当前表达式树暂无可应用的安全等价变换。')
          eqBody.append(empty)
        }else{
          for(const s of suggestions){
            const card=document.createElement('div')
            card.style.cssText='display:grid;gap:6px;padding:8px;border:1px solid var(--border);border-radius:10px'
            const title=document.createElement('strong')
            title.textContent=WS.t(s.ruleName.en,s.ruleName.it,s.ruleName.zh)
            const cond=document.createElement('small')
            cond.className='hint'
            cond.textContent=WS.t(s.precondition.en,s.precondition.it,s.precondition.zh)
            const diff=document.createElement('pre')
            diff.className='code'
            diff.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;margin:0'
            diff.textContent='− '+s.beforeExpr+'\n+ '+s.afterExpr
            const applyBtn=document.createElement('button')
            applyBtn.type='button'
            applyBtn.className='btn btn--sm btn--primary'
            applyBtn.textContent=WS.t('Apply rewrite','Applica riscrittura','应用等价变换')
            applyBtn.onclick=()=>{
              if(events.signal.aborted||!DDB.sqlUnlocked()||originalTree!==JSON.stringify(state.model.root)){
                renderExpr()
                return
              }
              state.model=normalize({...state.model,root:structuredClone(s.after) as Expr})
              state.sel=null
              activeLineage=null
              pushNow();refresh();fitView()
              ui.toast(WS.t('Applied equivalence (Undo available)','Equivalenza applicata (annullabile)','已应用条件改写（支持撤销）'),'ok')
            }
            card.append(title,cond,diff,applyBtn)
            eqBody.append(card)
          }
        }
        eqDet.append(eqSum,eqBody)
        insp.append(eqDet)
      }
      const actions=box.querySelector<HTMLElement>('.insp-actions')
      if(!actions||actions.querySelector('[data-ra-format]'))return
      const add=(name:string,run:()=>void)=>{
        const button=document.createElement('button')
        button.className='btn btn--sm'
        button.type='button'
        button.dataset.raFormat=name
        button.textContent=name
        button.onclick=run
        actions.append(button)
      }
      add(WS.t('Edit expression','Modifica espressione','编辑表达式'),editExpression)
      for(const [kind,label,suffix,mime] of [['unicode','Unicode','.ra.txt','text/plain'],['ascii','ASCII','.ascii.txt','text/plain'],['latex','LaTeX','.tex','text/plain'],['mathml','MathML','.mml','application/mathml+xml']] as const){
        add(label,()=>DDB.io.download(slug(state.model.name||'relational-algebra')+suffix,formatAlgebra(state.model.root,kind),mime,true))
      }
    }

    const tabs=[viewRefs.tab_insp,viewRefs.tab_checks,viewRefs.tab_expr].filter(Boolean)
    const tabPanels:Record<string,HTMLElement>=__EXAM__?{insp:viewRefs.raTabInsp}:{insp:viewRefs.raTabInsp,checks:viewRefs.raTabChecks,expr:viewRefs.raTabExpr}
    function setTab(name:string) {
      const prev = state.tab;
      state.tab = name;
      tabs.forEach(function (b) {
        b.classList.toggle('active', b.getAttribute('data-tab')! === state.tab);
      });
      const panels = Object.values(tabPanels);
      const active = tabPanels[name];
      if (prev !== name && ui.switchPanel) ui.switchPanel(panels, active);
      else panels.forEach(function (el) { if (el) el.classList.toggle('hidden', el !== active); });
    }
    function updateToolbar() {
      const u = viewRefs.act_undo;
      const r = viewRefs.act_redo;
      if (u) { u.disabled = !(DDB.room.history('ra')||history).canUndo(); u.style.opacity = u.disabled ? '.5' : ''; }
      if (r) { r.disabled = !(DDB.room.history('ra')||history).canRedo(); r.style.opacity = r.disabled ? '.5' : ''; }
      tabs.forEach(function (b) {
        b.classList.toggle('active', b.getAttribute('data-tab')! === state.tab);
      });
      Object.keys(tabPanels).forEach(function (k) {
        const el = tabPanels[k];
        if (el) el.classList.toggle('hidden', state.tab !== k);
      });
    }

    /* ---------- 数据操作 ---------- */
    // 未选中时：若只有一个空占位符则填充它
    function addOp(kind:string) {const result=nkFields.operation(state,kind,state.sel,mkNode,KINDS)
        if(result===true){pushNow();refresh()}else if(result)ui.toast(result,'warn')}

    function deleteNode(id:string) {if(nkFields.operation(state,null,id,mkNode,KINDS)){pushNow();refresh()}}

    /* ---------- 保存 / 打开 / 导入导出 ---------- */
    function save() {
      ui.prompt({ title: WS.t('Save expression','Salva espressione','保存表达式'), label: WS.t('Name','Nome','名称'), value: state.model.name || 'Untitled expression' }).then(function (name) {
        if(events.signal.aborted)return
        if (!name) return;
        state.model.name = name;
        if (DDB.store.save('ra', name, state.model)) ui.toast(WS.t('Saved "'+name+'"','Salvata "'+name+'"','已保存「' + name + '」'), 'ok');
        else ui.toast(WS.t('Save failed: browser storage unavailable','Salvataggio non riuscito: archiviazione non disponibile','保存失败：浏览器存储不可用'), 'err');
      });
    }
    function open() {
      const items = DDB.store.list('ra');
      ui.modal({
        title:WS.t('Open expression','Apri espressione','打开表达式'),wide:false,
        ...savedModels(items,util.fmtAgo,{
          empty:WS.t('No saved expressions yet.','Nessuna espressione salvata.','还没有保存过表达式。'),
          open(name,close){
            const rec=DDB.store.load('ra',name)
            if(!rec?.model)return
            state.model=normalize(rec.model)
            state.sel=null
            history.reset()
            refresh()
            fitView()
            close()
          },
          remove(name){DDB.store.remove('ra',name);ui.toast(WS.t('Deleted "'+name+'"','Eliminata "'+name+'"','已删除「'+name+'」'))}
        })
      })

    }
    function exportJSON() {nkExport.json(DDB.io,slug(state.model.name||'relational-algebra')+'.ra',state.model)}
    function exportSvg() {
      if(isEmptyModel(state.model)){
        ui.toast(WS.t('Query tree is empty','L\'albero della query è vuoto','查询树还是空的'),'warn')
        return
      }
      const svg=exportRaSvg(state.model.root,state.model.name,{includeSchema:!__EXAM__})
      DDB.io.download(slug(state.model.name||'relational-algebra')+'.svg',svg,'image/svg+xml',true)
    }
    async function exportPng() {
      if(isEmptyModel(state.model)){
        ui.toast(WS.t('Query tree is empty','L\'albero della query è vuoto','查询树还是空的'),'warn')
        return
      }
      try{
        const svg=exportRaSvg(state.model.root,state.model.name,{includeSchema:!__EXAM__})
        const blob=await svgToPngBlob(svg,2)
        if(events.signal.aborted)return
        downloadBlob(slug(state.model.name||'relational-algebra')+'.png',blob)
        ui.toast(WS.t('Exported PNG','PNG esportato','已导出 PNG'),'ok')
      }catch{
        ui.toast(WS.t('PNG export failed','Esportazione PNG non riuscita','导出 PNG 失败'),'err')
      }
    }
    function importJSON() {
      DDB.io.pickFile('.json,application/json').then(function (f) {
        if(events.signal.aborted)return
        if (!f) return;
        try {
          const obj = JSON.parse(f.text);
          state.model = normalize(obj);
          state.sel = null; history.reset(); refresh(); fitView();
          ui.toast(WS.t('Imported ','Importato ','已导入 ') + f.name, 'ok');
        } catch (e) { ui.toast(WS.t('Import failed: invalid JSON','Importazione non riuscita: JSON non valido','导入失败：JSON 解析错误'), 'err'); }
      });
    }
    function exportExpr() {
      if(__EXAM__)return;DDB.io.download(slug(state.model.name||'relational-algebra')+'.txt',exprOf(state.model.root)+'\n','text/plain',true)}
    let copyTimer=0
    function copyExpr(btn:HTMLElement) {
      if(__EXAM__)return;
      DDB.io.copy(exprOf(state.model.root)).then(function (ok) {
        if(events.signal.aborted)return
        ui.toast(ok ? WS.t('Expression copied','Espressione copiata','已复制表达式') : WS.t('Copy failed; select manually','Copia non riuscita','复制失败，请手动选择'), ok ? 'ok' : 'err');
        if (!ok || !btn?.isConnected) return
        if(btn.dispatchEvent(new Event('nk:copied',{bubbles:true,cancelable:true}))===false)return
        clearTimeout(copyTimer)
        btn.textContent = WS.t('Copied','Copiato','已复制')
        copyTimer=window.setTimeout(()=>{btn.textContent=WS.t('Copy','Copia','复制')},1200)
      });
    }
    window.addEventListener('ddb:lang',()=>{
      if(commentsBtn)commentsBtn.textContent=WS.t('Comments','Commenti','评论')
      if(viewsBtn)viewsBtn.textContent=WS.t('Saved views','Viste salvate','保存视角')
      if(exportSvgBtn)exportSvgBtn.textContent=WS.t('Export SVG','Esporta SVG','导出 SVG')
      if(exportPngBtn)exportPngBtn.textContent=WS.t('Export PNG','Esporta PNG','导出 PNG')
      syncExtLabels?.()
      refresh({languageOnly:true})
    },{signal:events.signal})

    /* ---------- 规范化 ---------- */
    function normalize(model:unknown) {return nkModels.ra(model,emptyModel,uid,mkNode,KINDS)}

    /* ---------- 命令 ---------- */
    function command(act:string, el:HTMLElement) {return nkCommands.ra(act,el,{ui,state,canvasEl,history,addOp,applyView,deleteNode,emptyModel,everyNode,exportJSON,fitView,importJSON,open,pushNow,redo,refresh,save,scrollSelectedIntoView,undo,zoomAt,...(__EXAM__?{}:{issues,copyExpr,exportExpr,renderExpr,sampleModel,setTab})})}

    function scrollSelectedIntoView(){
      if(!state.sel)return
      const node=findNode(state.model.root,state.sel)?.node
      const size=geo[state.sel]
      if(node?.x===undefined||node.y===undefined||!size)return
      const {view}=state
      const w=canvasEl.clientWidth,h=canvasEl.clientHeight
      const left=node.x*view.s+view.x,top=node.y*view.s+view.y
      if(left>=40 && top>=40 && left+size.w*view.s<=w-40 && top+size.h*view.s<=h-40)return
      view.x=w/2-(node.x+size.w/2)*view.s
      view.y=h/2-(node.y+size.h/2)*view.s
      camera!.applyView(255)
    }

    /* ---------- 刷新 ---------- */
    function refresh(opts:{keepInspector?:boolean,languageOnly?:boolean}={}) {
      const sample=window.nkRenderSample,start=sample?performance.now():0
      opts = opts || {};
      const shift=beforeTree(mountedCards)
      if(!opts.languageOnly)tour?.reset()
      renderNodes();
      renderEdges();
      shift?.(mountedCards,renderEdges)
      renderOutline();
      if(!__EXAM__){renderChecks();renderExpr()}
      if (!opts.keepInspector) renderInspector();
      updateToolbar();
      if(!opts.languageOnly)saveDraft();
      sample?.(start)
    }

    /* ---------- 事件 ---------- */
    listen('click', function (e) {
      const tab = util.closest(e.target, '[data-tab]');
      if (tab && root.contains(tab)) {
        const name = tab.getAttribute('data-tab')!;
        if (!__EXAM__ && name === 'checks') renderChecks();
        else if (!__EXAM__ && name === 'expr') renderExpr();
        setTab(name);
        return;
      }
      const bindEl = util.closest(e.target, '[data-bind]');
      if (bindEl) return;
      const actEl = util.closest(e.target, '[data-act]');
      if (actEl && root.contains(actEl)) {
        if (actEl.dataset.act === 'comments') { openComments(); return; }
        if (actEl.dataset.act === 'saved-views') { openViews(); return; }
        if (actEl.dataset.act === 'export-svg') { exportSvg(); return; }
        if (actEl.dataset.act === 'export-png') { void exportPng(); return; }
        command(actEl.getAttribute('data-act')!, actEl);
        return;
      }
      if (util.closest(e.target, '.tool-left,.tool-right,.side-toggle')) return;
      const nodeEl = util.closest(e.target, '.ra-node');
      if (nodeEl) {
        state.sel = nodeEl.getAttribute('data-node');
        state.tab = 'insp';
        refresh();
        scrollSelectedIntoView();
        return;
      }
      state.sel = null;
      refresh();
    });

    listen('input', function (e) {
      const el = e.target as HTMLInputElement;
      if (!el || !el.getAttribute || !el.getAttribute('data-bind')) return;
      const key = el.getAttribute('data-bind');
      const r = state.sel ? findNode(state.model.root, state.sel) : null;
      if (!r) return;
      if(key==='name'||key==='cols'||key==='pred'||key==='cond'||key==='aggs'||key==='groupBy'||key==='map')r.node[key]=el.value;
      else return;
      schedulePush();
      refresh({ keepInspector: true });
    });
    listen('change', function (e) {
      const el = e.target as HTMLInputElement;
      if (!el || !el.getAttribute || !el.getAttribute('data-bind')) return;
      steps.finish();
      refresh({ keepInspector: true });
    });

    canvasEl.addEventListener('wheel', function (e) {
      e.preventDefault();
      const rect = canvasEl.getBoundingClientRect();
      zoomAt(e.clientX - rect.left, e.clientY - rect.top, e.deltaY < 0 ? 1.12 : 1 / 1.12);
    }, { passive: false,signal:events.signal });

    function subtreeOf(id:string) {
      const found = findNode(state.model.root, id);
      const list:Branch[]=[];
      if (!found) return list;
      everyNode(found.node, function (n) { list.push({ n: n, ox: n.ox || 0, oy: n.oy || 0 }); });
      return list;
    }

    const gesture=bindCards({root,canvasEl,state,applyView,room:DDB.room,renderEdges,pushNow,
      busy:()=>ui.toast(WS.t('In use','In uso','其他成员正在拖动')),
      subtreeOf,get elements(){return mountedCards},
      boxes(){
        const rows=new Map<string,XY&{w:number,h:number}>()
        everyNode(state.model.root,n=>{
          const g=geo[n.id]
          if(g&&n.x!=null&&n.y!=null)rows.set(n.id,{...g,x:n.x+g.w/2,y:n.y+g.h/2})
        })
        return rows
      },
      finish:(id:string)=>{state.sel=id;pushNow();refresh();scrollSelectedIntoView()}},events.signal)


    function openComments(){
      const targets:{id:string,label:string}[]=[]
      everyNode(state.model.root,n=>{
        if(n.kind==='slot')return
        const sym=KINDS[n.kind]?.sym||n.kind
        const detail=n.name||n.pred||n.cols||n.cond||n.map||n.groupBy||n.id
        targets.push({id:n.id,label:`${sym} ${detail}`})
      })
      openAnnotationsDialog({
        title:WS.t('designQT comments','Commenti designQT','designQT 评论'),
        t:WS.t,
        signal:events.signal,
        targets,
        selectedTargetId:state.sel||undefined,
        getAnnotations:()=>normalizeAnnotations(state.model.annotations),
        setAnnotations:next=>{
          if(next.length)state.model.annotations=next
          else delete state.model.annotations
          pushNow();saveDraft()
        },
        onLocate:targetId=>{
          if(!findNode(state.model.root,targetId))return
          state.sel=targetId
          refresh();scrollSelectedIntoView()
        }
      })
    }
    function openViews(){
      openViewsDialog({
        title:WS.t('designQT saved views','Viste salvate designQT','designQT 保存视角'),
        t:WS.t,
        signal:events.signal,
        getView:()=>({...state.view}),
        applyView:(v,targetId)=>{
          Object.assign(state.view,v)
          if(targetId&&findNode(state.model.root,targetId))state.sel=targetId
          camera!.applyView(255)
          refresh()
        },
        selectedTargetId:state.sel||undefined,
        getViews:()=>normalizeSavedViews(state.model.savedViews),
        setViews:next=>{
          if(next.length)state.model.savedViews=next
          else delete state.model.savedViews
          pushNow();saveDraft()
        }
      })
    }
    bindEditorKeys(root,'ra',{
      undo,
      redo,
      delete:()=>{if(state.sel)deleteNode(state.sel)},
      'zoom-fit':fitView,
      'zoom-selection':()=>{if(state.sel)scrollSelectedIntoView()},
      layout:()=>{refresh();fitView()},
      cancel:()=>{if(state.sel){state.sel=null;refresh()}},
      search:()=>{
        const input=root.querySelector<HTMLInputElement>('input[type="search"]')
        input?.focus();input?.select?.()
      },
      comments:openComments
    },events.signal)

    /* ---------- 初始化 ---------- */
    const restored = loadDraft();
    state.model = normalize(state.model);
    if (restored) history.reset();
    if(!DDB.room.active&&!DDB.room.guest)history.resume?.(WS.id+':ra',normalize)
    WS.beginModel('ra', state.model);
    applyView();
    refresh();
    const initialFit=restored ? setTimeout(fitView,60) : undefined;

    function applyShared(value:Model) {
      clearTimeout(initialFit); drafts.cancel(); steps.cancel();

      state.model = normalize(value || emptyModel());
      if(state.sel&&!findNode(state.model.root,state.sel))state.sel=null; history.reset(); refresh();
    }
    DDB.room.attach('ra',{
      root,
      cancelDrag:gesture.cancel,
      view:()=>({...state.view}),
      follow:v=>{Object.assign(state.view,v);applyView()},
      read(){
        const model=structuredClone(state.model);
        everyNode(model.root,n=>{delete n.x;delete n.y;delete n.bx;delete n.by});
        return model;
      },
      snapshot:()=>structuredClone({model:state.model,view:state.view}),
      write:applyShared,
      restore(saved){state.view=saved.view;applyShared(saved.model);applyView()},
      busy:gesture.busy
    });

    /* 触屏双指缩放（手机 / 平板） */
    bindPinch(canvasEl,state,2.2,gesture.interrupt,()=>{applyView();renderEdges()},events.signal)
    return function unmount() {
      events.abort(); clearTimeout(copyTimer); tour?.destroy()
      clearTimeout(initialFit);
      drafts.dispose();
      steps.cancel();
      cards?.destroy();
      updateMap.destroy();
      raster?.destroy();
      root.replaceChildren();
    };
  }
  DDB.registerTool('ra', { title: 'designQT basic · 关系代数', mount: editorLifetime(mount) });
})();
