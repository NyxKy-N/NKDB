import {checkSummary} from './check-summary'
import {wheelStep} from './motion-geometry'
import {saveNamedModel,removeNamedModel} from './model-library'
import {guardEdit} from './edit-approval'
import {bounds} from './er-range'
import {confirmRemoval} from './removal'
import {linkInk} from './link-ink'
import {dialogOpen} from './dialog-open'
import {importModel} from './er-import'
import {savedModels} from './saved-models'
import {captureSelection} from './er-input-selection'
import {sameSnapshot} from '../tools/collab/snapshot'
import {fields,parentField} from './field-tree'
import {impactPreview,removeFieldKeys} from './er-impact'
import {camera} from './er-motion'
import {review} from './model-review'
import {bindDraft} from './draft-lifecycle'
import {createPanelStore,reactElement,nativeRef,mount as mountRoot,Fragment} from './react-ui'
import {showDialog,closeDialog} from './dialog-motion'
import {exportErNotationSvg,svgToPngBlob,downloadBlob,type ErNotation} from './vector-export'
import {createPlacement,type Cache} from './er-placement'
import {createConnections} from './er-connections'
import {arrange} from './er-layout'
import {preview} from './er-layout-preview'
import {attributeLayer} from './attribute-layer'
import type {Bind,Draft,Entity,Entry,External,Field,FK,Geometry,Isa,IsaStrategy,IsaStrategyAnalysis,Issue,Model,Owner,Point,Refresh,Relation,Runtime,Schema,State,Translate} from './er-types'
import type {ShapeDrag,FieldDrag,Pan,Pin} from './interaction'
declare const DDB:Runtime
declare const WS:{id:string,check(o:unknown):void,t:Translate,json:<T>(key:string,fallback:T)=>T,set:(key:string,value:unknown)=>void,beginModel:(key:string,m:Model)=>void,focusResult?:{kind:string,id:string,attr?:string,report?:string},reportSvg?:{signature:string,src:string}}
declare const ERSCHEMA:{checks:(m:Model)=>Issue[],build:(m:Model,linked?:boolean)=>Schema,analyzeIsaStrategy?:(m:Model,isa:Isa,strategy:IsaStrategy,t?:Translate)=>IsaStrategyAnalysis}
declare const __EXAM__:boolean
type ScreenServices={
  nkModels:{er:(v:unknown,uid:(p:string)=>string)=>Model}
  nkRecords:typeof import("./records").nkRecords
  nkGeometry:typeof import("./geometry").nkGeometry
  nkFields:typeof import("./models").nkFields
  nkMutations:typeof import("./models").nkMutations
  nkHits:typeof import("./hits").nkHits
  nkSize:typeof import("./dimensions").nkSize
  nkIsa:typeof import("./isa").nkIsa
  boardTools:typeof import('./board').boardTools
  nkPanels:typeof import('./panels').mountPanels
  nkEdges:typeof import('./edges').mountEdges
  nkBindEditorKeys:typeof import("./keymap").bindBoardKeys
  nkSchema:(host:HTMLElement,schema:Schema|null,t:Translate,dialect?:string)=>void
  nkInteraction:typeof import("./interaction").nkInteraction
  nkPointer:typeof import("./interaction").nkPointer
  nkMenus:typeof import("./menus").nkMenus
  nkNodes:typeof import("./nodes").nkNodes
  nkExport:typeof import("./export").nkExport
  nkNodeCanvas:typeof import('./node-canvas').nodeCanvas
  nkZoom:typeof import('./editor-zoom').mountZoom
  language:(update:()=>void,signal:AbortSignal)=>void
  transfer:import('./editor-layout').ToolTransfer
  nkInspector:typeof import("./inspector").nkInspector
  nkCommands:typeof import("./commands").nkCommands
}
import {editorLayout,editorServices,setEditorTab} from './editor-layout'
type LayoutRefs=Record<'erCanvas'|'erWorld'|'erNodes'|'erAttrNodes'|'erOverlay'|'erHint'|'erMenu'|'erEdgeMenu'|'erZoom'|'erCount'|'erOutline'|'erCheckCnt'|'erTabInsp'|'erTabChecks'|'erTabSchema'|'tab_insp'|'tab_checks'|'tab_schema',HTMLElement>&{erEdges:SVGSVGElement;live:HTMLButtonElement;undo:HTMLButtonElement;redo:HTMLButtonElement}
declare const nkSchemaExport:{schemaTextOf:(s:Schema)=>string,schemaSqlOf:(s:Schema,dialect?:string)=>string}

  const { util, ui, store, io } = DDB;
  const esc = util.esc;

  const TYPES = ['AUTO', 'INT', 'BIGINT', 'VARCHAR(64)', 'VARCHAR(255)', 'TEXT', 'DATE', 'TIMESTAMP', 'DECIMAL(10,2)', 'REAL', 'BOOLEAN'];
  const STORE_KIND = 'er';

  /* ---------------- 模型 ---------------- */
  function uid(p:string) { return util.uid(p); }
  function emptyModel():Model {
    return { version: 1, locked:[], name: 'Untitled ER model', entities: [], relationships: [], isas: [] };
  }

  /* ---------------- 挂载 ---------------- */
function isRecord(v:unknown):v is Record<string,unknown>{return !!v&&typeof v==='object'&&!Array.isArray(v)}
function ownerDrag(d:ShapeDrag):d is ShapeDrag&{model:Entity|Relation}{
  return (d.ntype==='entity'||d.ntype==='relationship')&&'attributes' in d.model&&'id' in d.model&&d.model.id===d.id
}
export function mountSurface(root:HTMLElement, adaptModel:(input:unknown)=>unknown) {
    const {nkModels,nkRecords,nkGeometry,nkFields,nkMutations,nkHits,nkSize,nkIsa,boardTools,nkPanels,nkEdges,
      transfer,nkInspector,nkCommands,language:watchLanguage,
      nkBindEditorKeys,nkSchema,nkInteraction,nkPointer,nkMenus,nkNodes,nkExport,nkNodeCanvas,nkZoom}=editorServices<ScreenServices>(root,'er')
    function normalize(m:unknown) {return nkModels.er(m,uid)}
    function sampleModel() {
      return normalize({
        name: '选课系统 (University)',
        entities: [
          { id: 'ent_person', name: 'Person', x: 520, y: 40, attributes: [
            { name: 'id', type: 'INT', key: true }, { name: 'name', type: 'VARCHAR(64)' }
          ] },
          { id: 'ent_dept', name: 'Department', x: 120, y: 340, attributes: [
            { name: 'id', type: 'INT', key: true }, { name: 'name', type: 'VARCHAR(64)' }
          ] },
          { id: 'ent_prof', name: 'Professor', x: 320, y: 250, attributes: [
            { name: 'email', type: 'VARCHAR(255)' }, { name: 'office', type: 'VARCHAR(64)' }
          ] },
          { id: 'ent_stu', name: 'Student', x: 760, y: 250, attributes: [
            { name: 'email', type: 'VARCHAR(255)' }, { name: 'birthDate', type: 'DATE' }
          ] },
          { id: 'ent_course', name: 'Course', x: 560, y: 560, attributes: [
            { name: 'id', type: 'INT', key: true }, { name: 'title', type: 'VARCHAR(255)' }, { name: 'credits', type: 'INT' }
          ] }
        ],
        relationships: [
          { id: 'rel_belongs', name: 'BelongsTo', x: 300, y: 470, participants: [
            { entityId: 'ent_dept', min: 1, max: 'N', role: '' },
            { entityId: 'ent_stu', min: 0, max: '1', role: '' }
          ] },
          { id: 'rel_teaches', name: 'Teaches', x: 640, y: 420, participants: [
            { entityId: 'ent_prof', min: 0, max: 'N', role: '' },
            { entityId: 'ent_course', min: 0, max: '1', role: '' }
          ] },
          { id: 'rel_enrolls', name: 'Enrolls', x: 780, y: 600, participants: [
            { entityId: 'ent_stu', min: 0, max: 'N', role: '' },
            { entityId: 'ent_course', min: 0, max: 'N', role: '' }
          ], attributes: [{ name: 'grade', type: 'DECIMAL(10,2)' }] }
        ],
        isas: [
          { id: 'isa_person', parentId: 'ent_person', childIds: ['ent_prof', 'ent_stu'], totality: 't', exclusivity: 'e' }
        ]
      });
    }

    const listeners=new AbortController()
    const {signal}=listeners
    const later=(callback:()=>void,delay:number)=>window.setTimeout(()=>{
      if(!signal.aborted)callback()
    },delay)
    const isFull = true; // designER basic 已移除，始终是完整版
    const state:State = {
      model: emptyModel(),
      view: { x: 40, y: 30, s: 1 },
      selected: null,
      selectedAttr: null,
      linking: false,
      linkFrom: null,
      tab: 'insp',
      schema: null,
      inspScroll: 0,
      hintCursor: null
    };
    let histTimer:number|undefined = undefined;
    let schemaTimer:number|undefined = undefined;
    let dirty = false;
    let drag:ShapeDrag|null = null;
    let attrDrag:FieldDrag|null = null;
    let pan:(Pan&Pin)|null = null;
    let pendingFrame:number|undefined
    function cancelDragFrame(){
      if(pendingFrame!==undefined)cancelAnimationFrame(pendingFrame)
      pendingFrame=undefined
    }
    signal.addEventListener('abort',cancelDragFrame,{once:true})

    /* ---------- DOM ---------- */
    const layoutEvents:import('./editor-layout').LayoutActions={click:onClick,input:bindInputs}
    const refs=editorLayout<LayoutRefs>(root,'er',isFull,layoutEvents)
    const inputs:HTMLInputElement[]=[]
    const editing=()=>root.contains(document.activeElement)&&document.activeElement instanceof HTMLElement&&document.activeElement.isContentEditable
    let linkToast:HTMLElement|undefined
    const canvasEl = refs.erCanvas;
    const worldEl = refs.erWorld;
    const nodesEl = refs.erNodes;
    const attrNodesEl = refs.erAttrNodes;
    const edgesEl = refs.erEdges;
    const overlayEl = refs.erOverlay;
    // User model text must not be interpreted by the global UI translator.
    nodesEl.dataset.i18nSkip=''
    attrNodesEl.dataset.i18nSkip=''
    overlayEl.dataset.i18nSkip=''
    const hintEl = refs.erHint;
    const menuEl = refs.erMenu;
    const edgeMenuEl = refs.erEdgeMenu;
    const EDGE_POP = { scale: 0.92, shift: 0.28, open: 200, close: 145 };
    const CPK_POP = { scale: 0.92, shift: 0.28, open: 200, close: 145 };

    /* ---------- 历史 ---------- */
    const history = DDB.createHistory({
      get: function () { return state.model; },
      set: function (m) { state.model = m; },
      limit: 80
    });
    history.reset();

    // During a room session Yjs owns undo. Retain the visitor's private
    // stack and establish a new host baseline only after disconnect.
    let roomEdited=false
    function pushHistory(){
      if(live.undo)roomEdited=true
      else history.push()
    }
    function pushNow() {
      if (!dirty) return;
      clearTimeout(histTimer);
      dirty = false;
      pushHistory();
      updateToolbar();
      saveDraft();
    }
    function commitChange() {
      dirty = true;
      pushNow();
    }
    function schedulePush() {
      dirty = true;
      clearTimeout(histTimer);
      histTimer = setTimeout(function () {
        if (!dirty) return;
        dirty = false;
        pushHistory();
        updateToolbar();
        saveDraft();
      }, 500);
    }

    /* ---------- 草稿自动保存（刷新后仍保留） ---------- */
    let draftTimer:number|undefined;
    let draftDeadline=0;
    let pendingModel=false;
    let personal:Draft|null = null, board:ReturnType<typeof boardTools>, composing=false;
    root.addEventListener('compositionstart',()=>composing=true,{signal});
    root.addEventListener('compositionend',()=>composing=false,{signal});
    // A disconnected entity insertion cannot change an existing stem, route
    // or hit target. Retain the old row objects that those layers reference.
    // Reordering, dependencies and any concurrent edits take the full path.
    function canReuseGeometry(){
      if(heavyScene())return true
      const m=state.model
      // Small shared drafts often start with independent, empty entities.
      // Keep the full pass whenever a geometric dependency could exist.
      return !!live.active && m.entities.length>0 && !m.relationships.length &&
        !m.isas.length && m.entities.every(e=>!e.attributes.length&&!e.fks?.length)
    }
    function isolatedInsert(next:Model,wire=false){
      const prev=state.model
      if(!canReuseGeometry()||dirty||next.entities.length<=prev.entities.length||
         next.entities.length-prev.entities.length>64)return false
      // Concurrent writers may insert *before* our local append. Match the
      // previous rows as an ordered subsequence, preserving the CRDT order.
      const ids=new Set<string>()
      const entities:Entity[]=[]
      let cursor=0
      for(const row of next.entities){
        const old=prev.entities[cursor]
        if(old&&old.id===row.id){
          if(!sameSnapshot(old,row))return false
          entities.push(old)
          cursor++
        }else{
          const added=wire?normalize({entities:[row]}).entities[0]:row
          if(added.attributes.length||added.fks.length||nodeById.has(added.id)||ids.has(added.id))return false
          ids.add(added.id)
          entities.push(added)
        }
      }
      if(cursor!==prev.entities.length||!sameSnapshot(prev,{...next,entities:prev.entities})||
         next.relationships.some(r=>r.participants.some(p=>ids.has(p.entityId)))||
         next.isas.some(i=>ids.has(i.id)||i.parentId&&ids.has(i.parentId)||i.childIds.some(id=>ids.has(id))))return false
      // Every unmodified subtree must come from the editor, never a frozen
      // partition or a writable reference owned by the transport.
      if(wire)Object.assign(next,prev)
      next.entities=entities
      next.relationships=prev.relationships
      next.isas=prev.isas
      return true
    }
    let deferredPaint=false
    const live = DDB.liveShare(refs.live, {
      renameQueued(id,before,after){
        const entity=getEntity(id)
        if(!entity||entity.name!==before||state.model.locked.some(lock=>lock.id===id)||
           !after.trim()||after.length>128||!live.lease(id))return false
        try{
          entity.name=after
          commitChange()
          refresh()
          return true
        }finally{live.lease('')}
      },
      insertQueued:center=>{addEntity({center})},
      normalizesInput:true,
      peek: () => state.model,
      get: () => util.clone(state.model),
      cursor:(id,p)=>board?.cursor(id,p),
      follow:id=>board?.follow(id),
      preview:()=>buildStandaloneSvg().svg,
      yieldDrag(id){
        if(board?.yieldDrag(id))return;
        if(drag?.id===id){
          const n=getNode(drag.ntype,id);
          if(n)Object.assign(n,{x:drag.ox,y:drag.oy});
          drag=null;
        }else if(attrDrag?.attrId===id){
          const field=findAttrModel(id);if(field)Object.assign(field,attrDrag.original);
          attrDrag=null;
        }else return;
        cancelDragFrame();board.guides.clear();renderNodes();drawEdges();
        ui.toast(WS.t('Moving elsewhere','Spostamento in corso','其他成员正在拖动'));
      },
      busy: () => composing || drag || attrDrag || board?.busy() || editing(),
      toolbar: updateToolbar,
      lock() { pushNow();root.inert = true; },
      set(model, first) {
        // A sparse insertion in a normalized room can reuse existing rows.
        // Match every existing field and normalize the new rows separately;
        // historical or concurrently modified rows take the full path.
        const candidate=!first&&model.entities?.length>256&&
          model.entities.length>state.model.entities.length ? {...model} : null
        const direct=candidate&&isolatedInsert(candidate,true)
        const next = candidate&&direct ? candidate : normalize(model)
        const isolated=!!direct||(!first&&isolatedInsert(next))
        if (first) {
          deferredPaint=false
          personal = { model: state.model, view: { ...state.view } };
          state.selected = state.selectedAttr = null;
          root.inert = false;
        }
        const input=document.activeElement instanceof HTMLInputElement?document.activeElement:null;
        const typing=input&&input.matches('#erTabInsp input[type=text]');
        const binding=typing&&input.dataset.bind;
        const restoreSelection=binding&&input?captureSelection(input):null;
        clearTimeout(histTimer);
        dirty = false;
        state.model = next;
        roomEdited=true
        refresh(first?{fit:true,synced:true}:{isolated,synced:true});
        if(restoreSelection){
          const field=inputs.find(el=>el.dataset.bind===binding);
          if(field)restoreSelection(field);
        }
      },
      restore() {
        root.inert = false;
        if (!personal) {
          if(deferredPaint&&!signal.aborted)paintPersonal()
          if(roomEdited){
            clearTimeout(histTimer)
            dirty=false
            history.reset()
          }
          roomEdited=false
          return
        }
        Object.assign(state, personal);
        personal = null;
        roomEdited=false
        state.selected = state.selectedAttr = null;
        attrLayoutCache = Object.create(null);
        clearTimeout(histTimer)
        dirty=false
        applyView();
        refresh();
      }
    });
    const nodeById = new Map<string,HTMLElement>();
    const isaDrafts = new Map<string,IsaStrategy>();
    let lastCountSig = '';
    const countSig = () => state.model.entities.length + ':' + state.model.relationships.length + ':' + state.model.isas.length;
    const heavyScene=()=>nodeById.size>160||attrElements.size>600
    const lens=camera(canvasEl,signal,()=>state.view,paintView,heavyScene)
    const boardRefresh=(opts?:FrameOptions)=>refresh(opts||(state.selected&&countSig()===lastCountSig?{keepInspector:true}:undefined))
    board=boardTools({guest:()=>live.guest,nodeById,moveView:v=>lens.to(v),resizeView:()=>paintView(true,true),distribute:(ids,attr,mode)=>spreadAttributes(ids,attr,mode),geometry:computeGeo,siblings:id=>siblingPositions(id),occupied:()=>!!(drag||attrDrag||pan),resetCache:()=>{attrLayoutCache=Object.create(null)},root,canvas:canvasEl,world:worldEl,state,
      layers:refs,hasCanvas:()=>!!nodeSheet?.visible(),
      all:()=>[...state.model.entities.map(node=>({ntype:'entity',node})),...state.model.relationships.map(node=>({ntype:'relationship',node}))],select,refresh:boardRefresh,applyView,fitView,center:viewCenter,findAttr:findAttrModel,commit:commitChange,edges:drawEdges,live});
    function saveDraft(syncModel=true,viewOnly=false) {
      if(syncModel){
        live.update();
        if (live.undo) updateToolbar();
      }
      clearTimeout(draftTimer);
      if (live.guest) { draftTimer=undefined; return; }
      // Continuous wheel/keyboard events must not starve a committed edit.
      // Keep the original deadline even while the quiet period restarts.
      const now=performance.now()
      if(draftTimer===undefined){
        pendingModel=false
        draftDeadline=now+1200
      }
      // A dense camera gesture changes only the local viewport. Serializing
      // the whole model mid-gesture competes with the next canvas frame.
      // Keep the hard deadline for every edit, including already synced ones.
      if(!viewOnly)pendingModel=true
      if(!pendingModel&&heavyScene())draftDeadline=now+1200
      draftTimer = setTimeout(saveSettledDraft, Math.max(0,Math.min(200,draftDeadline-now)));
    }
    function saveSettledDraft(){
      // Never persist an intermediate drag that can still be cancelled.
      // Explicit flushes on lifecycle transitions bypass this delay.
      if(drag || attrDrag || (heavyScene() && board?.busy())){
        draftTimer=setTimeout(saveSettledDraft,120)
        return
      }
      writeDraft()
    }
    function writeDraft() {
      draftTimer=undefined;
      if(live.guest)return;
        if (!DDB.draft) return;
        DDB.draft.save('er', { model: state.model, view: lens.snapshot() });
    }
    function flushDraft(){
      if(!root.isConnected||live.guest||(!draftTimer&&!(dirty)) )return;
      clearTimeout(draftTimer);draftTimer=undefined;
      writeDraft();
    }
    const releaseDraftListeners=bindDraft(flushDraft)
    function loadDraft() {
      const d = DDB.draft && DDB.draft.load('er');
      if (!d || !d.model) return false;
      const m = normalize(d.model);
      if (!m.entities.length && !m.relationships.length) return false;
      state.model = m;
      if (d.view && typeof d.view.s === 'number') {
        state.view = {
          x: Number(d.view.x) || 40, y: Number(d.view.y) || 30,
          s: util.clamp(Number(d.view.s) || 1, 0.2, 2.2)
        };
      }
      return true;
    }

    function layoutFeedback(){
      if(state.model.entities.length+state.model.relationships.length<=80&&window.nkMotion?.enabled('layout'))
        canvasEl.dispatchEvent(new Event('nk:layout-start'))
    }
    function undo() {
      pushNow();
      isaDrafts.clear();
      if (live.undo) { live.undo.undo(); return; }
      if (history.undo()) { normalizeSelection(); layoutFeedback(); refresh(); }
    }
    function redo() {
      isaDrafts.clear();
      if (live.undo) { live.undo.redo(); return; }
      if (history.redo()) { normalizeSelection(); layoutFeedback(); refresh(); }
    }

    /* ---------- 查找 ---------- */
    let renderIndex:{entities:Map<string,Entity>,rels:Map<string,Relation>,keys:Map<Owner,{top:number,child:number,total:number}>,external:Map<Entity,External[]>}|null=null
    function getEntity(id:string) { return renderIndex ? renderIndex.entities.get(id) : state.model.entities.find(function (e) { return e.id === id; }); }
    function getRel(id:string) { return renderIndex ? renderIndex.rels.get(id) : state.model.relationships.find(function (r) { return r.id === id; }); }
    function getIsa(id:string) { return state.model.isas.find(function (i) { return i.id === id; }); }
    function getNode(ntype:string,id:string) {
      if (ntype === 'entity') return getEntity(id);
      if (ntype === 'relationship') return getRel(id);
      if (ntype === 'isa') return getIsa(id);
      return undefined;
    }
    function nodeName(n:Owner|Isa|null|undefined) { return (n && n.name) || '（未命名）'; }
    function allNodes(){return [
      ...state.model.entities.map(node=>({node,ntype:'entity'})),
      ...state.model.relationships.map(node=>({node,ntype:'relationship'})),
      ...state.model.isas.map(node=>({node,ntype:'isa'}))
    ]}
    function normalizeSelection() {nkRecords.normalize(state,getNode)}

    /* ---------- 视图 ---------- */
    const panels = nkPanels(refs.erOutline,refs.erTabChecks,WS.t);
    function updateFontGeometry(){
          if(deferredPaint||!state.model||editing())return
          attrLayoutCache=Object.create(null);renderNodes();drawEdges()
        }
        document.fonts?.addEventListener('loadingdone',updateFontGeometry)
    const nodeSheet=nkNodeCanvas?.(canvasEl,nodesEl,()=>state.view,attrNodesEl,edgesEl);
    const raster = nkEdges?.(canvasEl,edgesEl,()=>state.view,()=>drag??attrDrag);
    const zoomHost=refs.erZoom
    const zoomControl = nkZoom?.(zoomHost, scale => zoomAt(scale/lens.targetScale(),undefined,undefined,true));
    function applyView() {
      lens.stop()
      paintView()
    }
    function paintView(intermediate=false,resizing=false) {
      if(signal.aborted)return;
      worldEl.style.transform = 'translate(' + state.view.x + 'px,' + state.view.y + 'px) scale(' + state.view.s + ')';
      const {x,y,s}=state.view
      if(!resizing){
        const level=Math.log2(Math.max(.01,s)),fraction=level-Math.floor(level)
        const spacing=16*2**fraction
        canvasEl.style.setProperty('--nk-grid',spacing+'px')
        canvasEl.style.setProperty('--nk-grid-alpha',(fraction*100).toFixed(2)+'%')
      }
      canvasEl.style.setProperty('--nk-grid-origin',x+'px '+y+'px')
      // A splitter changes only the projection. The board and card canvas
      // already observe this size. Do not record a pan, draft or history step.
      if(resizing){
        raster?.view()
        return
      }
      board?.observeView(intermediate)
      board?.paint();
      raster?.view();
      nodeSheet?.view();
      const z = zoomHost;
      if (zoomControl) zoomControl.update(state.view.s);
      else if (z) z.textContent = Math.round(state.view.s * 100) + '%';
      // Pan and zoom are local, and never require a CRDT model comparison.
      if(!intermediate)saveDraft(false,true);
    }
    function viewCenter() {
      const r = canvasEl.getBoundingClientRect();
      return {
        x: (r.width / 2 - state.view.x) / state.view.s,
        y: (r.height / 2 - state.view.y) / state.view.s
      };
    }
    function fitView(forceMin?:number,animate=false,viewport?:Pick<DOMRect,"width"|"height">,geometry?:Geometry) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      const boxes=geometry??computeGeo()
      for(const id in boxes){
        const {x,y,w,h,ntype}=boxes[id]
        if(ntype==='isa')continue
        minX=Math.min(minX,x-w/2)
        minY=Math.min(minY,y-h/2)
        maxX=Math.max(maxX,x+w/2)
        maxY=Math.max(maxY,y+h/2)
      }
      if (!isFinite(minX)) { state.view = { x: 40, y: 30, s: 1 }; applyView(); return; }
      // 属性小球同样参与取景（它们连在实体/关系周围，会比节点本身更靠外）
      visitBounds(({x,y,w,h})=>{
        minX=Math.min(minX,x-w/2-30)
        minY=Math.min(minY,y-h/2-26)
        maxX=Math.max(maxX,x+w/2+30)
        maxY=Math.max(maxY,y+h/2+26)
      })
      const r = viewport??canvasEl.getBoundingClientRect();
      const pad = 64;
      const bw = Math.max(maxX - minX, 1);
      const bh = Math.max(maxY - minY, 1);
      const autoMin = r.width < 640 ? 0.2 : (r.width < 900 ? 0.34 : 0.62);
      const minFit = Math.min(forceMin || autoMin, autoMin);
      const s = util.clamp(Math.min((r.width - pad * 2) / bw, (r.height - pad * 2) / bh), minFit, 1.2);
      const target={s,x:r.width/2-(minX+bw/2)*s,y:r.height/2-(minY+bh/2)*s}
      if(animate)return lens.to(target)
      Object.assign(state.view,target)
      applyView();
    }
    function centerNode(ntype:string,id:string,attrId?:string,participantId?:string,issue?:string) {
      const n = getNode(ntype, id);
      if (!n) return;
      if (ntype === 'isa') {
        const par = 'parentId' in n && n.parentId ? getEntity(n.parentId) : null;
        if (par) { centerNode('entity', par.id,undefined,undefined,issue); return; }
      }
      const {w,h}=nkSize.size(ntype,clipLabel(n.name,14))
      const r = canvasEl.getBoundingClientRect();
      const s=issue?Math.max(.85,state.view.s):state.view.s
      const point=attrId?ownerCentre('attr',attrId):participantId?paintEdges.cardCentre(id,participantId):undefined
      lens.to({s,x:r.width/2-(point?.x??n.x+w/2)*s,y:r.height/2-(point?.y??n.y+h/2)*s})
    }
    function zoomAt(factor:number,cx?:number,cy?:number,stepped=false) {
      if (!menuEl.hidden) hideNodeMenu(false);
      if (!edgeMenuEl.hidden) hideEdgeMenu(false);
      const r = canvasEl.getBoundingClientRect();
      const sx = cx == null ? r.width / 2 : cx - r.left;
      const sy = cy == null ? r.height / 2 : cy - r.top;
      const wx = (sx - state.view.x) / state.view.s;
      const wy = (sy - state.view.y) / state.view.s;
      const ns = util.clamp(lens.targetScale()*factor,0.2,2.2)
      const target={x:sx-wx*ns,y:sy-wy*ns,s:ns}
      if(stepped||cx!=null){
        // The click listener runs before the first camera frame. Supply the
        // final percentage so the rolling digits never sample the old value.
        if(cx==null&&cy==null)zoomHost?.querySelector('select')?.dispatchEvent(
          new CustomEvent('nk:zoom-pick',{bubbles:true,detail:Math.round(ns*100)}))
        return lens.to(target,stepped?96:48)
      }
      Object.assign(state.view,target)
      applyView()
    }

    /* ---------- 渲染：节点 ---------- */


    /* ---------- 渲染：实体 / 关系 / ISA 节点 ---------- */
    /* 某个实体 / 关系下的主键名（含子属性），按模型顺序 */
    function keyNamesOf(owner:Owner) {
      const names:string[] = [];
      (owner.attributes || []).forEach(function (a) {
        if (a.children?.length || a.composite) {
          const kids = fields(a.children || []).filter(c => !c.children?.length && !c.composite);
          const keyed = kids.filter(c => c.key);
          if (keyed.length) keyed.forEach(c => names.push(c.name));
          else if (a.key) kids.forEach(c => names.push(c.name));
        } else if (a.key) {
          names.push(a.name);
        }
      });
      return names;
    }
    /* 复合键摘要：最多展示两个键名，其余折叠为 +N，避免实体框随键数量无限变宽 */

    /* ---------- 外键（引用的另一端实体的主键） ---------- */
    function findAttrById(owner:Owner|undefined,attrId:string):Field|null {
      if (!owner) return null;
      let found:Field|null = null;
      (owner.attributes || []).forEach(function (a) {
        if (a.id === attrId) found = a;
        fields(a.children || []).forEach(function (c) { if (c.id === attrId) found = c; });
      });
      return found;
    }
    function findEffectiveAttrById(ent:Entity|undefined,attrId:string,seen=new Set<string>()):Field|null {
      if (!ent || seen.has(ent.id)) return null;
      seen.add(ent.id);
      const direct = findAttrById(ent, attrId);
      if (direct) return direct;
      if (ent.weak) {
        for (const rel of state.model.relationships) {
          const mine = rel.participants.find(p => p.entityId === ent.id);
          if (!mine || mine.max !== '1') continue;
          const others = rel.participants.filter(p => p.entityId !== ent.id);
          if (others.length !== 1) continue;
          const owner = getEntity(others[0].entityId);
          if (!owner || owner.id === ent.id) continue;
          const hit = findEffectiveAttrById(owner, attrId, seen);
          if (hit) return hit;
        }
      } else {
        const isa = state.model.isas.find(i => i.parentId && i.childIds.includes(ent.id));
        if (isa?.parentId) {
          const par = getEntity(isa.parentId);
          const hit = findEffectiveAttrById(par, attrId, seen);
          if (hit) return hit;
        }
      }
      for (const f of ent.fks || []) {
        const refEnt = getEntity(f.refEntityId);
        const hit = findEffectiveAttrById(refEnt, attrId, seen);
        if (hit) return hit;
      }
      return null;
    }
    function keyAttrList(entity:Entity) {
      const out:Field[] = [];
      (entity.attributes || []).forEach(function (a) {
        if (a.children?.length || a.composite) {
          const kids = fields(a.children || []).filter(c => !c.children?.length && !c.composite && !c.multi);
          const keyed = kids.filter(c => c.key && !(c.derived && !c.derived.stored));
          if (keyed.length) out.push(...keyed);
          else if (a.key) out.push(...kids.filter(c => !(c.derived && !c.derived.stored)));
        } else if (a.key && !a.multi && !(a.derived && !a.derived.stored)) {
          out.push(a);
        }
      });
      return out;
    }
    function fkEntries(ent:Entity) {
      const out:Entry[] = [];
      (ent.fks || []).forEach(function (f) {
        const target = getEntity(f.refEntityId);
        const ref = findEffectiveAttrById(target, f.refAttrId);
        const rel = f.relId ? getRel(f.relId) : null;
        if (!target || !ref || !ref.key) return;
        out.push({ fk: f, target: target, ref: ref, rel: rel });
      });
      return out;
    }
    function fkLabel(e:Entry) {
      return e.target.name + '.' + e.ref.name;
    }
    function fkIsIdentifying(ent:Entity,fk:FK) {
      if (!fk) return false;
      if (typeof fk.inPk === 'boolean') return fk.inPk;
      return ent ? keyAttrList(ent).length === 0 : false;
    }
    /* 外部标识关系（标识外键 / 弱实体标识关系）：用于画布上绘制 chiave esterna / chiave composta */
    function externalIdRelIds(ent:Entity) {
      if(!renderIndex||!ent)return collectExternalIds(ent);
      if(!renderIndex.external.has(ent))renderIndex.external.set(ent,collectExternalIds(ent));
      return renderIndex.external.get(ent)!;
    }
    function collectExternalIds(ent:Entity) {
      if (!ent) return [];
      const byRel:Record<string,External> = Object.create(null);
      const order:External[] = [];
      fkEntries(ent).forEach(function (e) {
        if (!e.rel || !fkIsIdentifying(ent, e.fk)) return;
        if (!byRel[e.rel.id]) {
          byRel[e.rel.id] = { relId: e.rel.id, rel: e.rel, labels: [] };
          order.push(byRel[e.rel.id]);
        }
        byRel[e.rel.id].labels.push(fkLabel(e));
      });
      if (ent.weak) {
        const explicitRels = state.model.relationships.filter(r => r.identifying === true && r.participants.some(p => p.entityId === ent.id));
        if (explicitRels.length) {
          explicitRels.forEach(rel => {
            const labels:string[] = [];
            rel.participants.forEach(p => {
              if (p.entityId === ent.id) return;
              const owner = getEntity(p.entityId);
              if (!owner || owner.id === ent.id) return;
              const ownerKeys = keyNamesOf(owner);
              labels.push(owner.name + '.' + (ownerKeys[0] || 'id'));
            });
            if (labels.length && !byRel[rel.id]) {
              byRel[rel.id] = { relId: rel.id, rel, labels };
              order.push(byRel[rel.id]);
            }
          });
        } else {
          let best = null;
          for (let i = 0; i < state.model.relationships.length; i += 1) {
            const rel = state.model.relationships[i];
            if (rel.identifying === false) continue;
            const mine = rel.participants.find(function (p) { return p.entityId === ent.id; });
            if (!mine || mine.max !== '1') continue;
            const others = rel.participants.filter(function (p) { return p.entityId !== ent.id; });
            if (others.length !== 1) continue;
            const owner = getEntity(others[0].entityId);
            if (!owner || owner.id === ent.id) continue;
            if (mine.min >= 1) { best = { rel: rel, owner: owner }; break; }
            if (!best) best = { rel: rel, owner: owner };
          }
          if (best && !byRel[best.rel.id]) {
            const ownerKeys = keyNamesOf(best.owner);
            const lbl = best.owner.name + '.' + (ownerKeys[0] || 'id');
            byRel[best.rel.id] = { relId: best.rel.id, rel: best.rel, labels: [lbl] };
            order.push(byRel[best.rel.id]);
          }
        }
      }
      return order;
    }

    /* ---------- 键 chip 详情浮层：点击复合键 / 外键查看完整键名 ---------- */
    let cpkPop:ReturnType<typeof nkMenus.keys>|null = null;
    function cpkLang() {
      const l = String(document.documentElement.lang || 'en').toLowerCase();
      if (l.indexOf('it') === 0) return 'it';
      if (l.indexOf('zh') === 0) return 'zh';
      return 'en';
    }
    function cpkTexts(isComposite:boolean,count:number) {
      const l = cpkLang();
      if (l === 'it') return { title: isComposite ? 'Chiave composta' : 'Chiave', count: count + (count === 1 ? ' chiave' : ' chiavi'), close: 'Chiudi' };
      if (l === 'zh') return { title: isComposite ? '复合键' : '键', count: count + ' 个键', close: '关闭' };
      return { title: isComposite ? 'Composite key' : 'Key', count: count + (count === 1 ? ' key' : ' keys'), close: 'Close' };
    }

    function hideCpkPop(animate?:boolean) {
      if (!cpkPop) return;
      const pop = cpkPop.pop;
      cpkPop = null;
      const remove = function () { if (pop && pop.parentNode) pop.parentNode.removeChild(pop); };
      if(animate&&pop)nkMenus.closeKey(pop,remove)
      else remove();
    }
    function showCpkPop(chip:HTMLElement|import('./hits').LocatedKey) {hideCpkPop(false);cpkPop=nkMenus.keys(chip,cpkTexts,ui,CPK_POP)}
    function toggleCpkPop(chip:HTMLElement|import('./hits').LocatedKey) {
      if (cpkPop && cpkPop.chip === (chip instanceof HTMLElement?chip:chip.source)) { hideCpkPop(true); return; }
      showCpkPop(chip);
    }
    function onCpkPointerDown(e:PointerEvent) {
      if (!cpkPop) return;
      if(!(e.target instanceof Element))return;
      if (e.target.closest<HTMLElement>('#cpkPop') || e.target.closest<HTMLElement>('.er-cpk, .er-fk') || (canvasEl.contains(e.target)&&nkHits.resolve(canvasEl,e)?.kind==='key')) return;
      hideCpkPop(true);
    }
    function onCpkKeyDown(e:KeyboardEvent) {
      if (e.key === 'Escape' && cpkPop) { e.preventDefault(); hideCpkPop(true); }
    }
    function onCpkWheel(e:WheelEvent) {
      if(!(e.target instanceof Element))return;
      if (!cpkPop || e.target.closest<HTMLElement>('#cpkPop')) return;
      hideCpkPop(true);
    }
    document.addEventListener('pointerdown', onCpkPointerDown, true);
    document.addEventListener('keydown', onCpkKeyDown);
    window.addEventListener('wheel', onCpkWheel, { passive: true, capture: true });
    nodesEl.addEventListener('click', function (e) {
      if(!(e.target instanceof Element))return;
      const chip = e.target.closest<HTMLElement>('.er-cpk, .er-fk');
      if (!chip || !nodesEl.contains(chip) || state.linking) return;
      e.preventDefault();
      e.stopPropagation();
      toggleCpkPop(chip);
    });
    nodesEl.addEventListener('keydown', function (e) {
      if(!(e.target instanceof Element))return;
      const chip = e.target.closest<HTMLElement>('.er-cpk, .er-fk');
      if (!chip || !nodesEl.contains(chip) || state.linking) return;
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
      toggleCpkPop(chip);
    });
    /* 某个实体可选的外键来源：它能参与的每个关系里，另一端实体的主键属性 */
    function fkCandidates(ent:Entity) {
      const seen:Record<string,number> = Object.create(null);
      const out:{entity:Entity,attr:Field,relId:string,relName:string}[] = [];
      state.model.relationships.forEach(function (r) {
        if (!r.participants.some(function (p) { return p.entityId === ent.id; })) return;
        r.participants.forEach(function (p) {
          if (p.entityId === ent.id) return;
          const other = getEntity(p.entityId);
          if (!other) return;
          keyAttrList(other).forEach(function (a) {
            const key = other.id + '|' + a.id;
            if (seen[key]) return;
            seen[key] = 1;
            out.push({ relId: r.id, relName: r.name, entity: other, attr: a });
          });
        });
      });
      return out;
    }

    function pruneFks() {
      let changed=false
      state.model.entities.forEach(function (ent) {
        if (!Array.isArray(ent.fks)) { ent.fks = []; changed=true; return; }
        if(!ent.fks.length)return
        const next = ent.fks.filter(function (f) {
          const target = getEntity(f.refEntityId);
          const ref = findEffectiveAttrById(target, f.refAttrId);
          const rel = f.relId ? getRel(f.relId) : null;
          return !!(target && ref && (!f.relId || rel));
        });
        if(next.length!==ent.fks.length){ent.fks=next;changed=true}
      });
      return changed
    }
    function clipLabel(name:string,max:number) {
      if(typeof name==='string' && name.length<=(max||14))return name
      var chars = Array.from(String(name == null ? '' : name));
      if (chars.length <= (max || 14)) return String(name == null ? '' : name);
      return chars.slice(0, max || 14).join('') + '\u2026';
    }
    function relWidth(name:string) {return nkSize.size('relationship',name).w}
    function renderNodes(geometry?:Geometry,isolated=false) {
      const shapes=nkNodes.er(nodesEl,state.model,clipLabel,nodeById,live.guest&&state.model.entities.length+state.model.relationships.length>1000);
      for(const row of shapes){
        board.track(row.node,row.x,row.y)
        if(geometry){
          const {model,w,h,rel}=row
          geometry[model.id]={x:model.x+w/2,y:model.y+h/2,w,h,ntype:rel?'relationship':'entity'}
        }
      }
      if(geometry)for(const {id,x,y} of state.model.isas)geometry[id]={x,y,w:0,h:0,ntype:'isa'}
      if(!isolated)renderAttrNodes();
      window.nkMotion?.scene(shapes.length,attrElements.size,state.model.relationships.length+state.model.isas.length)
      nodeSheet?.setNodes(shapes);
      paintSelection();
    }

    /* ---------- 渲染：属性小球（每个属性一个连着实体的圆） ---------- */
    function ownerKeyStats(rootKind:string,rootId:string) {
      const owner = rootKind === 'entity' ? getEntity(rootId) : getRel(rootId);
      if (!owner) return { top: 0, child: 0, total: 0 };
      if(renderIndex?.keys.has(owner))return renderIndex.keys.get(owner)!;
      let top = 0, child = 0;
      owner.attributes.forEach(function (a) {
        if (a.children?.length) {
          fields(a.children).forEach(function (c) { if (c.key && !c.children?.length) child++; });
        } else if (a.key) {
          top++;
        }
      });
      const stats={top,child,total:top+child};
      renderIndex?.keys.set(owner,stats);
      return stats;
    }
    let attrGroups:import('./attribute-layer').Group[] = []
    const {elements:attrElements,update:updateAttributes}=attributeLayer(attrNodesEl,nkNodes)
    function renderAttrNodes(){
      attrGroups=updateAttributes(state.model,attrLayoutCache,ownerKeyStats,externalIdRelIds,live.guest&&!outlineRendered&&nodeById.size>1000)
    }

    /* 找到属性（含子属性）的模型对象 */
    function findAttrModel(id:string) {return nkRecords.find(state.model,id)}

    let attrLayoutCache:Record<string,Cache>=Object.create(null)
    function markField(el:HTMLElement,x:number,y:number,w:number,h:number,translationOnly=false){
      board.track(el,x,y)
      nodeSheet.mark(el,x,y,w,h,translationOnly)
    }
    const {fieldBox,ownerCentre,layoutAttrs,drawnAttrs,visitBounds,siblingPositions,spreadAttributes}=createPlacement({
      get model(){return state.model},get groups(){return attrGroups},
      deferMarkers:()=>live.guest&&!outlineRendered&&nodeById.size>1000,
      mark:markField,
      get cache(){return attrLayoutCache},get fan(){return !!board.config.fan},
      computeGeo
    })

    /* ---------- 渲染：连线 ---------- */
    function computeGeo() {return nkSize.geometry(allNodes(),clipLabel)}
    function edgePoint(from:Point,to:Point,shape:Geometry[string]) {return nkGeometry.edgePoint(from,to,{...shape,ntype:shape.ntype??"entity"})}
    // Limit indexes to a synchronous paint. Undo and remote edits replace arrays.
    function indexedPaint<T>(paint:(arg?:T)=>void,arg?:T) {
      if(renderIndex)return paint(arg);
      const entities=new Map<string,Entity>(),rels=new Map<string,Relation>()
      for(const e of state.model.entities)entities.set(e.id,e)
      for(const r of state.model.relationships)rels.set(r.id,r)
      renderIndex = {entities,rels,keys:new Map(),external:new Map()};
      try { return paint(arg); } finally { renderIndex = null; }
    }
    function drawEdges(preGeo?:Geometry) {return indexedPaint(paintEdges,preGeo);}
    // Link labels use delegated handlers. Preserve DOM identity (and focus)
    // for unchanged SVG primitives and buttons during pointer updates.
    const paintEdges=createConnections({state,edgesEl,overlayEl,setScene:nodeSheet?.setScene,connections:nodeSheet?.connections,board,raster,computeGeo,layoutAttrs,edgePoint,externalIdRelIds,keyNamesOf,fkEntries,fkIsIdentifying,fkLabel});
    function isaConstraint(isa:Isa) {return nkIsa.constraint(isa)}

    /* ---------- 渲染：左侧结构树 ---------- */
    let outlineLimit=0
    function outlinePage(){
      const m=state.model
      const entities=m.entities.slice(0,outlineLimit)
      const relationships=m.relationships.slice(0,outlineLimit-entities.length)
      const isas=m.isas.slice(0,outlineLimit-entities.length-relationships.length)
      panels.outline({entities,relationships,isas},state.selected??undefined)
      showOutlineCount()
    }
    let outlineRendered=false
    function renderOutline() {
        outlineRendered=true
        panels.outline(state.model,state.selected??undefined);
        showOutlineCount()
    }
    function showOutlineCount(){
        const cnt=refs.erCount;
        if(cnt)cnt.textContent=state.model.entities.length+WS.t(' entities',' entità',' 个实体')+' · '+state.model.relationships.length+WS.t(' relationships',' relazioni',' 个关系');
    }

    /* ---------- 链接（ISA / 关系参与端） ---------- */
    function startLink(mode:string,node:Owner) {
      if (state.linking === mode && state.linkFrom && node && state.linkFrom.id === node.id) {
        cancelLink();
        ui.toast('已取消链接');
        return;
      }
      hideNodeMenu(true)
      hideEdgeMenu(true)
      removeRing()
      state.linking = mode;
      state.linkFrom = node ? { ntype: node.type, id: node.id, name: node.name } : null;
      updateLinkHint();
      refresh({ keepInspector: false });
    }
    function cancelLink() {
      removeRing()
      state.linking = null;
      state.linkFrom = null;
      updateLinkHint();
      refresh({ keepView: true });
    }
    function resolveLink(ntype:string,id:string) {
      const from = state.linkFrom;
      if (!from) return;
      if (from.id === id) { ui.toast('不能链接到自身', 'err'); return; }
      if (state.linking === 'isa-new' || (typeof state.linking === 'string' && state.linking.startsWith('isa-group:'))) {
        if (from.ntype !== 'entity' || ntype !== 'entity') { ui.toast(WS.t('ISA link requires two entities', 'Il collegamento ISA richiede due entità', 'ISA 链接需要两个实体'), 'err'); return; }
        const parent = getEntity(from.id), child = getEntity(id);
        if (!parent || !child) return;
        const childHas = state.model.isas.find(i => i.childIds.includes(child.id));
        if (childHas) { ui.toast(WS.t('Already has a parent: ISA does not allow multiple parents', 'Ha già un padre: ISA non consente più padri', '已有父实体：ISA 不允许继承多个实体'), 'err'); return; }
        if (isaWouldCycle(child.id, parent.id)) { ui.toast(WS.t('Cannot form an inheritance cycle', 'Impossibile creare un ciclo di ereditarietà', '不能形成循环继承（实体不能成为自己后代的子实体）'), 'err'); return; }
        let isa:Isa|undefined;
        if (state.linking === 'isa-new') {
          const existing = state.model.isas.filter(i => i.parentId === parent.id).length;
          isa = { id: uid('isa'), type: 'isa', name: existing ? 'ISA ' + (existing + 1) : 'ISA', x: (parent.x + child.x) / 2, y: (parent.y + child.y) / 2 - 40, parentId: parent.id, childIds: [], totality: 't', exclusivity: 'e' };
          state.model.isas.push(isa);
        } else {
          const targetIsaId = state.linking.slice('isa-group:'.length);
          isa = getIsa(targetIsaId);
        }
        if (!isa) { cancelLink(); return; }
        isa.childIds.push(child.id);
        cancelLink();
        commitChange();
        select('isa', isa.id, null);
        ui.toast(child.name + ' ⇢ ' + parent.name + ' (' + isa.name + ')');
      } else if (state.linking === 'isa') {
        if (from.ntype !== 'entity' || ntype !== 'entity') { ui.toast('ISA 链接需要两个实体', 'err'); return; }
        const child = getEntity(from.id), parent = getEntity(id);
        if (!parent || !child) return;
        const childHas = state.model.isas.find(function (i) { return i.childIds.indexOf(child.id) >= 0; });
        if (childHas) { ui.toast('已有父实体：ISA 不允许继承多个实体', 'err'); return; }
        if (isaWouldCycle(child.id, parent.id)) { ui.toast('不能形成循环继承（实体不能成为自己后代的子实体）', 'err'); return; }
        const selectedIsa = state.selected?.ntype === 'isa' ? getIsa(state.selected.id) : undefined;
        let isa = (selectedIsa && selectedIsa.parentId === parent.id ? selectedIsa : undefined)
          || state.model.isas.find(function (i) { return i.parentId === parent.id; });
        if (!isa) {
          isa = { id: uid('isa'), type: 'isa', name: 'ISA', x: (parent.x + child.x) / 2, y: (parent.y + child.y) / 2 - 40, parentId: parent.id, childIds: [], totality: 't', exclusivity: 'e' };
          state.model.isas.push(isa);
        }
        isa.childIds.push(child.id);
        cancelLink();
        commitChange();
        select('entity', child.id, null);
        ui.toast(child.name + ' ⇢ ' + parent.name + '：ISA 链接已创建');
      } else if (state.linking === 'part') {
        if (from.ntype !== 'relationship' || ntype !== 'entity') { ui.toast('关系链接需要选择实体', 'err'); return; }
        const rel = getRel(from.id), ent = getEntity(id);
        if (!rel || !ent) return;
        const occ = rel.participants.filter(function (p) { return p.entityId === ent.id; }).length;
        if (occ >= 2) {
          ui.toast(ent.name + ' 已在该关系中连接了两次', 'err'); return;
        }
        rel.participants.push({ id: uid('part'), entityId: ent.id, min: 0, max: 'N', role: '',bendX:0,bendY:0 });
        cancelLink();
        commitChange();
        select('relationship', rel.id, null);
        ui.toast(occ === 1
          ? '已添加自反参与端，建议在右侧设置角色名'
          : (rel.name + ' ⇤ ' + ent.name + '：参与端已添加（默认 (0,N)，可在右侧改基数）'));
      }
    }

    let inspectorHadSelection=false, issueCount=0;
    function renderInspector() {
        const host=refs.erTabInsp;
        if(!state.selected){
          inputs.length=0
          panels.overview(host,state.model,!__EXAM__ && isFull?issueCount:null);
          if(inspectorHadSelection)host.scrollTop=0;
          inspectorHadSelection=false;
          return;
        }
        inspectorHadSelection=true;
        // React patches the inspector children in place. Keep native scroll anchoring.
        panels.clearOverview(host);
        nkInspector.er(host,state.model,state.selected,state.selectedAttr??undefined,state.linking||"",TYPES,{
          fkEntries,fkLabel,fkIsIdentifying,fkCandidates,
          ...(__EXAM__ ? {} : {
            cardHint,
            analyzeIsaStrategy: (window as Window&{ERSCHEMA?:typeof ERSCHEMA}).ERSCHEMA?.analyzeIsaStrategy,
            isaDraftStrategy: (id:string) => isaDrafts.get(id)
          })
        },inputs);
    }

    const SQL_DIALECTS = ['PostgreSQL', 'MySQL', 'SQLite', 'MariaDB', 'SQL Server', 'Oracle'];
    let sqlDialect = 'PostgreSQL';
    if (!__EXAM__) {
      try {
        const saved = sessionStorage.getItem('nkdb:er-dialect');
        if (saved && SQL_DIALECTS.includes(saved)) sqlDialect = saved;
      } catch {}
    }
    let cardHint:(rel:Relation)=>string, renderChecks:()=>void, renderSchema:()=>void, rebuildOutputs:()=>void, schemaTextOf:(schema:Schema)=>string, schemaSqlOf:(schema:Schema,dialect?:string)=>string, sendToNoer:()=>void;

    if (!__EXAM__) {
    cardHint = function(rel) {
      if (rel.participants.length !== 2) return '';
      const ps = rel.participants;
      const m1 = ps[0].max, m2 = ps[1].max;
      if (m1 === '1' && m2 === '1') return WS.t('1:1 · Put a unique foreign key on the side with total participation.','1:1 · Inserisci una chiave esterna univoca sul lato con partecipazione totale.','两端最大值均为 1 → 1:1 关系，外键放在完全参与的一侧（并加唯一约束）。');
      if (m1 === 'N' && m2 === 'N') return WS.t('N:M · Create a junction table.','N:M · Crea una tabella associativa.','两端最大值均为 N → N:M 关系，需要新建关联表。');
      const one = ps[0].max === '1' ? ps[0] : ps[1];
      const many = one === ps[0] ? ps[1] : ps[0];
      const e1 = getEntity(one.entityId), e2 = getEntity(many.entityId);
      const a=e1?.name??'1',b=e2?.name??'N'
      return WS.t('1:N · The foreign key in '+a+' references the primary key of '+b+'.',
        '1:N · La chiave esterna in '+a+' punta alla chiave primaria di '+b+'.',
        '1:N 关系 → 外键放在 '+a+'（最大基数为 1 的一侧），引用 '+b+' 的主键。');
    }

    /* ---------- 渲染：检查与输出 ---------- */
    let badgeTimer:number|undefined
    const cancelBadge=()=>{
      clearTimeout(badgeTimer)
      badgeTimer=undefined
    }
    signal.addEventListener('abort',cancelBadge,{once:true})
    renderChecks = function() {
      if((heavyScene()||live.active) && state.tab!=='checks'){
        // Keep one bounded refresh for the badge. Read the current model
        // when it runs, and cancel it if the full panel is opened first.
        badgeTimer??=window.setTimeout(function validateAfterInput(){
          badgeTimer=undefined
          if(!signal.aborted && root.isConnected){
            // A whole-model check can take several frames on a large graph.
            // Keep the latest request pending until the current drag finishes.
            if(drag||attrDrag||pan||board.busy()){
              badgeTimer=window.setTimeout(validateAfterInput,120)
              return
            }
            const previous=issueCount
            checkCurrentModel()
            if(previous!==issueCount&&!state.selected&&state.tab==='insp')renderInspector()
          }
        },600)
        return
      }
      cancelBadge()
      checkCurrentModel()
    }
    function checkCurrentModel(){

      const cnt = refs.erCheckCnt;
      let checks:Issue[] = [];
      let extra:ReturnType<typeof review>|undefined
      try {
        const erSchema=(window as Window&{ERSCHEMA?:typeof ERSCHEMA}).ERSCHEMA
        checks = erSchema ? erSchema.checks(state.model) : []
        const model=state.model
        const ignored=WS.json<string[]>('optionalChecksOff',[])
        extra=review(model,WS.t,{
          ignored:Array.isArray(ignored)?ignored:[],
          save(rules){WS.set('optionalChecksOff',rules);renderChecks()},
          apply(){
            if(model!==state.model||root.inert||!root.isConnected)return
            commitChange();refresh()
          },
          editable:()=>model===state.model&&!root.inert&&root.isConnected
        })
        checks.push(...extra.issues)
        const nested=(owner:Owner,ntype:string)=>{
          for(const a of fields(owner.attributes)){
            if(!a.composite&&!a.children?.length)continue
            const names=new Set<string>()
            const issue=(attrId:string,text:string)=>checks.push({
              level:'err',msg:owner.name+'.'+a.name+' · '+text,target:{id:owner.id,ntype,attrId}
            })
            if(!a.children?.length)issue(a.id,WS.t('Empty composite attribute','Attributo composto vuoto','复合属性缺少子属性'))
            for(const child of a.children||[]){
              const key=child.name.trim().toLowerCase()
              if(!key)issue(child.id,WS.t('Missing subattribute name','Sottoattributo senza nome','子属性缺少名称'))
              else if(names.has(key))issue(child.id,WS.t('Duplicate subattribute','Sottoattributo duplicato','子属性重名')+' · '+child.name)
              names.add(key)
            }
          }
        }
        for(const owner of state.model.entities)nested(owner,'entity')
        for(const owner of state.model.relationships)nested(owner,'relationship')
      }catch{
        checks.push({level:'err',msg:WS.t('Validation incomplete. Check imported data.','Controllo incompleto. Verifica i dati importati.','检查未完成，请核对导入数据。')})
      }
      const summary=checkSummary(checks,WS.t)
      issueCount=summary.problems
      if (cnt) {
        const description=[summary.label,summary.detail,summary.total].join(' · ')
        if(cnt.textContent!==String(issueCount))cnt.textContent=String(issueCount)
        cnt.title=description
        cnt.setAttribute('aria-label',description)
        cnt.style.background = issueCount ? 'var(--danger-soft)' : 'var(--surface-2)'
        cnt.style.color = issueCount ? 'var(--danger)' : 'var(--muted)'
      }
      if(state.tab!=='checks')return;
      return panels.checks(state.model,checks,state.schema?.tables?.length||0,extra?.controls());

    }
    }

    if (!__EXAM__) {
    window.addEventListener('ddb:sql-unlock',function(){
      if(!DDB.sqlUnlocked()) setTab('insp');
      rebuildOutputs();
      renderSchema();
    }, {signal:listeners.signal});
    renderSchema = function() {
      if(!DDB.sqlUnlocked()){ const tab=refs.erTabSchema; if(tab.firstChild)mountRoot(null,tab); return; }
      if(state.tab!=='schema')return;
      const box = refs.erTabSchema;
      return nkSchema(box,state.schema,WS.t,sqlDialect);
    }

    /* ---------- 刷新 ---------- */
    rebuildOutputs = function() {
      try {
        state.schema = DDB.sqlUnlocked() && (window as Window&{ERSCHEMA?:typeof ERSCHEMA}).ERSCHEMA ? ERSCHEMA.build(state.model,true) : null;
      } catch (e) {
        state.schema = null;
        console.error(e);
      }
    }
    }
    type FrameOptions=Refresh&{fit?:boolean,synced?:boolean,isolated?:boolean}
    function refresh(opts?:FrameOptions) {
      const sample=window.nkRenderSample
      if(!sample)return indexedPaint(refreshView,opts)
      const start=performance.now()
      try{return indexedPaint(refreshView,opts)}finally{sample(start)}
    }
    function refreshView(opts?:FrameOptions) {
      opts = opts || {};
      // On room entry, take the viewport measurement before mounting thousands
      // of editable targets. Fit once after geometry, before the first cull.
      const viewport=opts.fit?board.viewport():undefined
      normalizeSelection();
      if(!menuEl.hidden&&menuEl.dataset.node&&!getNode(menuEl.dataset.ntype!,menuEl.dataset.node))hideNodeMenu(true)
      if(!edgeMenuEl.hidden&&edgeMenuEl.dataset.nkOrigin!=='close'){
        const {kind,id,relId,pid}=edgeMenuEl.dataset
        if(kind==='isa'){
          const isa=id&&getIsa(id)
          if(isa)nkMenus.syncIsa(edgeMenuEl,isa.id,isaConstraint(isa))
          else hideEdgeMenu(true)
        }else{
          const part=relId && getRel(relId)?.participants.find(p=>p.id===pid)
          if(part && pid)nkMenus.syncCard(edgeMenuEl,relId,pid,part)
          else hideEdgeMenu(true)
        }
      }
      const pruned=pruneFks();
      const geometry:Geometry|undefined=opts.isolated&&!pruned?undefined:Object.create(null)
      renderNodes(geometry,!geometry);
      if(viewport)paintEdges(geometry,undefined,undefined,()=>fitView(undefined,false,viewport,geometry))
      else if(!geometry)board.paint()
      else drawEdges(geometry);
      // Mount the visible rows immediately. During collaboration the full
      // outline can cost several frames, so fill it in pages between edits.
      const total=state.model.entities.length+state.model.relationships.length+state.model.isas.length
      if(!outlineRendered && live.guest && total>1000){
        if(!outlineLimit){
          outlineLimit=256
          const tree=refs.erOutline
          const finish=()=>{if(!outlineRendered&&root.isConnected)renderOutline()}
          tree.addEventListener('focusin',finish,{signal,once:true})
          tree.addEventListener('wheel',finish,{signal,passive:true,once:true})
          tree.addEventListener('touchstart',finish,{signal,passive:true,once:true})
          document.addEventListener('keydown',event=>{
            if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='f')finish()
          },{signal})
          const more=()=>{
            if(outlineRendered||signal.aborted||!root.isConnected)return
            if(drag||attrDrag||pan||board.busy()){later(more,120);return}
            const m=state.model
            outlineLimit+=256
            if(outlineLimit>=m.entities.length+m.relationships.length+m.isas.length)return renderOutline()
            outlinePage()
            later(more,48)
          }
          later(more,100)
        }
        outlinePage()
      }else renderOutline();
      if (!__EXAM__) {
      rebuildOutputs();
      renderChecks();
      renderSchema();
      }
      if (!opts.keepInspector) renderInspector();
      lastCountSig = countSig();
      updateToolbar();
      updateLinkHint();
      hintEl.style.display = (state.model.entities.length||state.model.relationships.length||state.model.isas.length) ? 'none' : 'block';
      saveDraft(!opts.synced||pruned);
    }
    function updateToolbar() {
      const u = refs.undo;
      const r = refs.redo;
      if (u) u.disabled = !(live.undo || history).canUndo();
      if (r) r.disabled = !(live.undo || history).canRedo();
    }
    function updateLinkHint() {
      let el=linkToast
      if (!state.linking) { removeRing(); if(el){mountRoot(null,el);el.remove();linkToast=undefined} canvasEl.classList.remove('linking'); return; }
      canvasEl.classList.add('linking');
      if (!el) {
        el = document.createElement('div');
        linkToast=el
        el.className = 'er-link-toast';
        canvasEl.parentNode?.appendChild(el);
      }
      if (state.linkFrom) {
        const n = getNode(state.linkFrom.ntype, state.linkFrom.id);
        mountRoot(reactElement(Fragment,null,[reactElement('b',null,nodeName(n)),
          reactElement('span',null,state.linking === 'part'
            ? '　已选中 · 点击实体添加参与端 · Esc 取消'
            : (state.linking === 'isa-new' || (typeof state.linking === 'string' && state.linking.startsWith('isa-group:')))
              ? WS.t('  Selected · Click a child entity · Esc to cancel', '  Selezionato · Clicca un’entità figlia · Esc per annullare', '　已选中 · 点击子实体加入 ISA 组 · Esc 取消')
              : '　已选中 · 点击另一个实体设为父实体 · Esc 取消')]),el)
      } else {
        mountRoot(reactElement('span',null,'链接模式 · 先点击起点，再点击目标 · Esc 取消'),el)
      }
    }
    function setTab(name:string) {
      if (!__EXAM__) {
      if(name==='schema'&&!DDB.sqlUnlocked())return;
      }
      const prev = state.tab;
      state.tab = name;
      if (!__EXAM__) {
      if(name==='checks'){renderChecks();}
      if(name==='schema'){renderSchema();}
      }
      for(const t of [refs.tab_insp,refs.tab_checks,refs.tab_schema]){
        if(t)setEditorTab(t,t.dataset.tab===name)
      }
      const panels = __EXAM__ ? [refs.erTabInsp] : [refs.erTabInsp,refs.erTabChecks,refs.erTabSchema];
      const active = __EXAM__ ? panels[0] : name === 'checks' ? panels[1] : (name === 'schema' ? panels[2] : panels[0]);
      if (prev !== name && ui.switchPanel) ui.switchPanel(panels, active);
      else panels.forEach(function (el) { if (el) el.classList.toggle('hidden', el !== active); });
    }

    /* ---------- 元素小菜单：改名 / 删除 / 链接 ---------- */
    function hideNodeMenu(animate?:boolean) {nkMenus.hide(menuEl,animate,ui,EDGE_POP)}
    function hideEdgeMenu(animate?:boolean) {nkMenus.hide(edgeMenuEl,animate,ui,EDGE_POP)}

    function showCardMenu(relId:string,pid:string,rect:DOMRect) {nkMenus.card({canvasEl,edgeMenuEl,menuEl,ui,EDGE_POP,hideNodeMenu,hideEdgeMenu},relId,pid,rect,getRel(relId)?.participants.find(p=>p.id===pid))}
    function showIsaMenu(isaId:string,rect:DOMRect) {const isa=getIsa(isaId);if(isa)nkMenus.isa({canvasEl,edgeMenuEl,menuEl,ui,EDGE_POP,hideNodeMenu,hideEdgeMenu},isaId,rect,isaConstraint(isa))}
    function showNodeMenu(ntype:string,id:string) {const anchor=ntype==='isa'?paintEdges.isaLabels.get(id):nodeById.get(id);
        nkMenus.node({canvasEl,edgeMenuEl,menuEl,ui,EDGE_POP,hideNodeMenu,hideEdgeMenu},ntype,id,anchor||null,!!getNode(ntype,id))}
    /* ---------- 选择 ---------- */
    /* 只切换选中类，避免整块 DOM 重建造成一次闪烁 */

    function paintSelection() {nkInteraction.paint(state,nodeById,attrElements,overlayEl,paintEdges.isaLabels);}
    function select(ntype:string|null,id?:string,attrId?:string|null) {nkInteraction.select(state,ntype,id,attrId);paintSelection();renderOutline();renderInspector();updateToolbar();}

    /* ---------- 新建元素 ---------- */
    function uniqueFrom(list:{name:string}[],base:string) {
      return util.uniqueName(base + live.suffix, list.map(function (x) { return x.name; }));
    }
    function focusResult() {
      const match = WS.focusResult;
      if (!match || !root.isConnected) return;
      delete WS.focusResult;
      if(match.report&&match.report!==WS.id)return
      if(match.report&&!root.querySelector('[data-return-report]')){
        const back=document.createElement('a')
        back.className='btn btn--sm'
        back.dataset.returnReport=''
        back.dataset.i18nSkip=''
        back.textContent='‹ '+WS.t('Report','Relazione','作业报告')
        back.href='#/tools/report'
        root.querySelector('.tool-bar .dd-file-menu')?.after(back)
      }
      if (!getNode(match.kind,match.id)) return;
      select(match.kind,match.id,match.attr);
      centerNode(match.kind,match.id);
    }
    // A cached editor is reattached without running its mount frame again.
    window.addEventListener('nk:route-ready',()=>{
      if(document.body.dataset.route==='er'&&root.isConnected)focusResult()
      else root.querySelector('[data-return-report]')?.remove()
    },{signal})
    window.addEventListener('nkdb:focus',focusResult);
    const focusFrame=requestAnimationFrame(focusResult);

    // Score nearby slots without moving any existing element.
    const placementOffsets=(()=>{
      const candidates=[[0,0]];
      for(let ring=1;ring<=10;ring++) for(let i=-ring;i<=ring;i++) {
        candidates.push([i,ring],[i,-ring]);
        if(Math.abs(i)<ring)candidates.push([ring,i],[-ring,i]);
      }
      candidates.sort((a,b)=>Math.hypot(...a)-Math.hypot(...b));
      return candidates;
    })();
    function vacant(x:number,y:number) {
      // Mark the small range of candidate centres forbidden by each box.
      // Keep exactly the prior distance ordering and strict overlap bounds.
      const blocked=new Uint8Array(21*21);
      let right=-Infinity;
      for(const b of Object.values(computeGeo())){
        right=Math.max(right,b.x);
        const w=(b.w||170)/2+155,h=(b.h||70)/2+116;
        const left=Math.max(-10,Math.floor((b.x-x-w)/285)+1);
        const last=Math.min(10,Math.ceil((b.x-x+w)/285)-1);
        const top=Math.max(-10,Math.floor((b.y-y-h)/195)+1);
        const bottom=Math.min(10,Math.ceil((b.y-y+h)/195)-1);
        for(let i=left;i<=last;i++)for(let j=top;j<=bottom;j++)blocked[(i+10)*21+j+10]=1;
      }
      for(const [i,j] of placementOffsets)if(!blocked[(i+10)*21+j+10])return {x:x+i*285,y:y+j*195};
      return {x:right+350,y};
    }
    function addEntity(opts?:{center?:Point,focusName?:boolean}) {
      const isolated=canReuseGeometry()&&!dirty&&!drag&&!attrDrag&&!board.busy()
      const c=opts?.center||viewCenter()
      const n=nkMutations.insert(state.model,'entity',vacant(c.x,c.y),uid,uniqueFrom)
      // Match the normalized remote row before publishing the local insert.
      // No edge or attribute layout depends on a new disconnected entity.
      Object.assign(n,{fks:[]})
      dirty=true
      pushNow()
      state.selected={ntype:n.type,id:n.id,attrOnly:false}
      state.selectedAttr=null
      refresh({synced:true,isolated})
      if(opts?.focusName)focusInspectorName()
      return n
    }
    function addRelationship() {const c=viewCenter(),n=nkMutations.insert(state.model,'relationship',vacant(c.x,c.y),uid,uniqueFrom)
        dirty=true;pushNow();state.selected={ntype:n.type,id:n.id,attrOnly:false};state.selectedAttr=null;refresh({synced:true});return n}

    function focusInspectorName() {
      later(function () {
        const list = inputs;
        for (let i = 0; i < list.length; i += 1) {
          const binding=JSON.parse(list[i].getAttribute('data-bind')||'{}');
          if (binding.f==='name' && (!state.selectedAttr || (binding.childId || binding.attrId)===state.selectedAttr)) {
            list[i].focus();
            list[i].select();
            return;
          }
        }
      }, 20);
    }

    function addAttribute(ownerKind:string,ownerId:string) {const change=nkFields.editAttribute(state.model,ownerKind,ownerId,undefined,undefined,true,live.suffix,uid,util.uniqueName)
          if(!change)return;state.selectedAttr=change.selected;dirty=true;pushNow();refresh({synced:true})
          focusInspectorName()
          if(change.first)ui.toast(WS.t('Subattribute added; "'+change.first+'" is now a composite attribute','Sottoattributo aggiunto; "'+change.first+'" è ora un attributo composto','已添加子属性，“'+change.first+'”现在是复合属性'))}
    /* 工具栏 / 左栏的「＋ 属性」：按当前选中推断归属 */
    function addAttributeFromSelection() {
      const sel = state.selected;
      if (!sel) { ui.toast('先选中一个实体或关系，再添加属性'); return; }
      if (sel.ntype === 'entity') { addAttribute('entity', sel.id); return; }
      if (sel.ntype === 'relationship') { addAttribute('rel', sel.id); return; }
      ui.toast('ISA 上不能直接加属性，选中它下面的实体试试', 'warn');
    }

    function pruneEmptyIsas() {
      const dropped = new Set<string>();
      state.model.isas = state.model.isas.filter(function (i) {
        const keep = !!(i.parentId && i.childIds && i.childIds.length > 0);
        if (!keep) dropped.add(i.id);
        return keep;
      });
      if (dropped.size) {
        if (state.model.locked) state.model.locked = state.model.locked.filter(item => !dropped.has(item.id));
        if (state.model.constraints?.length) {
          state.model.constraints = state.model.constraints
            .map(c => ({ ...c, targets: c.targets.filter(tid => !dropped.has(tid)) }))
            .filter(c => c.targets.length > 0);
        }
      }
    }
    const impacts=__EXAM__?undefined:impactPreview(root,signal,()=>state.model,kind=>{
      const room=(DDB as Runtime & {room:{initial:(key:string)=>unknown}}).room
      return room.initial(kind)
    },WS.t,ui)
    function deleteSelected() {
      // Remapped shortcuts can arrive via capture, before menu key handlers.
      if(!menuEl.hidden||!edgeMenuEl.hidden||cpkPop)return
      nkRecords.remove(state,getNode,delNode,delAttribute,delChild)
    }
    function delNode(ntype:string,id:string,source?:HTMLElement) {const n=getNode(ntype,id);if(!n)return
        const del=()=>{if(getNode(ntype,id)!==n)return
          nkMutations.remove(state.model,ntype,id);state.selected=null;state.selectedAttr=null;dirty=true;pushNow();refresh({synced:true})
          if(ntype==='entity')ui.toast('已删除实体 '+n.name,'ok')}
        if(impacts)return impacts.deleting({kind:ntype,id},del,source)
        const count=ntype==='entity'&&state.model.relationships.filter(r=>r.participants.some(p=>p.entityId===id)).length
        void confirmRemoval(WS.t,WS.t('Delete','Eliminare','删除')+' “'+n.name+'”?'+
          (count?' · '+WS.t('Affected relationships','Relazioni interessate','涉及关系')+' '+count:''),{source}).then(ok=>{if(ok&&!signal.aborted&&root.isConnected)del()})
    }

    function delAttribute(ownerKind:string,ownerId:string,attrId:string,childId?:string,source?:HTMLElement) {
      const owner=ownerKind==='entity'?getEntity(ownerId):getRel(ownerId)
      const item=owner&&findAttrById(owner,childId||attrId)
      if(!owner||!item)return
      const apply=()=>{
        const change=nkFields.editAttribute(state.model,ownerKind,ownerId,attrId,childId,false,live.suffix,uid,util.uniqueName)
        if(!change||findAttrById(owner,item.id))return
        removeFieldKeys(state.model,ownerId,item,ownerKind)
        state.selectedAttr=change.selected;dirty=true;pushNow();refresh({synced:true})
      }
      if(impacts)return impacts.deleting({kind:ownerKind,id:ownerId,field:item.id},apply,source)
      return confirmRemoval(WS.t,WS.t('Delete','Eliminare','删除')+' “'+item.name+'”?',{source}).then(ok=>{
        if(ok&&!signal.aborted&&root.isConnected&&getNode(ownerKind==='entity'?'entity':'relationship',ownerId)===owner&&findAttrById(owner,item.id)===item)apply()
      })
    }

    /* ---------- 几何位置 ---------- */

    /* ---------- 自动布局（感知属性光环 + Barycenter 降交叉 + 碰撞消解） ---------- */
    function autoLayout(mode?:string) {
      const ents = state.model.entities;
      if (!ents.length) return;
      hideNodeMenu(false); hideEdgeMenu(false);
      const geo = computeGeo();
      if(mode==='preview'){
        preview(state.model,()=>state.model,geo,board.selection(),WS.t,()=>{
          attrLayoutCache=Object.create(null)
          layoutFeedback();commitChange();refresh();fitView(.35,true)
        },signal)
        return
      }
      layoutFeedback()
      arrange(state.model,geo,id=>board.locked(id),name=>relWidth(clipLabel(name,14)))
      attrLayoutCache = Object.create(null);
      refresh();
      fitView(0.35,true);
      ui.toast('已重新排布', 'ok');
    }

    function saveModel() {
      void saveNamedModel('er',WS.t('Save to library','Salva in libreria','存入模型库'),root,()=>state.model,()=>{commitChange();refresh({synced:true})})
    }
    function openModal() {
      const list = store.list(STORE_KIND);
      ui.modal({
        title:'打开已保存的模型',wide:true,
        actions:[{label:'关闭',onClick:close=>close()}],
        ...savedModels(list,util.fmtAgo,{
          primary:true,empty:'还没有保存过模型。先点击工具栏「保存」。',
          open(name,close){
            const rec=store.load(STORE_KIND,name)
            if(!rec){ui.toast('读取失败','err');return}
            if(live.active){
              close()
              void applyImportedER(live.importTarget(),normalize(rec.model),rec.name)
              return
            }
            attrLayoutCache=Object.create(null)
            isaDrafts.clear()
            state.model=normalize(rec.model)
            history.reset()
            state.selected=null
            state.selectedAttr=null
            refresh()
            later(fitView,30)
            ui.toast('已打开：'+rec.name,'ok')
            close()
          },
          remove(name,_close,savedAt){
            const removed=removeNamedModel('er',name,savedAt)
            return removed
          }
        })
      })
    }
    function fileBaseName() {
      return (state.model.name || 'er-model').replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, '-');
    }
    function exportJson() {nkExport.json(io,fileBaseName(),state.model)}

    if (!__EXAM__) {
    schemaTextOf = function(schema) {return nkSchemaExport.schemaTextOf(schema)}
    schemaSqlOf = function(schema, dialect) {return nkSchemaExport.schemaSqlOf(schema, dialect || sqlDialect)}
    sendToNoer = function() {
      if (!state.model.entities.length && !state.model.relationships.length) {
        ui.toast(WS.t('Add an entity first', 'Aggiungi prima un’entità', '先添加实体再发送'), 'warn');
        return;
      }
      if (!live.guest && DDB.draft) DDB.draft.save('er', { model: state.model, view: lens.snapshot() });
      transfer.send('noer',()=>signal.aborted?null:state.model)
    }
    }
    function sendToTranslater() {
      if (!state.model.entities.length && !state.model.relationships.length) {
        ui.toast('先添加实体再转换', 'warn');
        return;
      }
      if (!live.guest && DDB.draft) DDB.draft.save('er', { model: state.model, view: lens.snapshot() });
      transfer.send('translater',()=>signal.aborted?null:state.model)
    }
    function buildStandaloneSvg() {return nkExport.build({state,board:{config:{transparent:!!board.config.transparent}},trace:(geo,pos,target)=>indexedPaint(()=>paintEdges(geo,target,pos)),computeGeo,layoutAttrs,ownerKeyStats,externalIdRelIds,esc,clipLabel,allNodes})}
    function exportSvg() {return nkExport.image('svg',fileBaseName(),!allNodes().length,buildStandaloneSvg,io,ui,{hd:!!board.config.hd,transparent:!!board.config.transparent})}
    function exportPng() {return nkExport.image('png',fileBaseName(),!allNodes().length,buildStandaloneSvg,io,ui,{hd:!!board.config.hd,transparent:!!board.config.transparent})}
    function openNotationExportModal() {
      if (!allNodes().length) {
        ui.toast(WS.t('Model is empty', 'Il modello è vuoto', '模型还是空的'), 'warn');
        return;
      }
      const dialog = document.createElement('dialog');
      dialog.className = 'ws-dialog';
      const panelStore=createPanelStore()
      const notation = panelStore.field<ErNotation>('crowsfoot');
      const currentSvg = () => exportErNotationSvg(state.model, notation.value);
      const app = panelStore.view(()=> {
        const svgMarkup = currentSvg();
        const previewSrc = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgMarkup);
        return reactElement('div',{ref:nativeRef({ cssText:'display:grid;gap:12px;min-width:min(600px,90vw)'}) }, [
          reactElement('h2',null,WS.t('Export Multi-Notation ER SVG', 'Esporta ER SVG in altra notazione', '导出多记法 ER 矢量图')),
          reactElement('div',{ className:'ws-row',ref:nativeRef({ cssText:'gap:10px;align-items:center;flex-wrap:wrap'}) }, [
            reactElement('label',{ref:nativeRef({ cssText:'display:flex;align-items:center;gap:6px;font-size:13px'}) }, [
              WS.t('Notation', 'Notazione', '记法'),
              reactElement('select',{
                'aria-label': WS.t('Notation', 'Notazione', '记法'),ref:nativeRef({
                value: notation.value,events:{
                onChange: (e: Event) => { notation.value = (e.target as HTMLSelectElement).value as ErNotation; }}})
              }, [
                reactElement('option',{ value: 'crowsfoot' }, "Crow's Foot (IE)"),
                reactElement('option',{ value: 'chen' }, WS.t('Classic Chen', 'Chen classico', '经典 Chen 记法')),
                reactElement('option',{ value: 'uml' }, WS.t('UML Class Diagram', 'Diagramma di classi UML', 'UML 类图'))
              ])
            ])
          ]),
          reactElement('div',{ref:nativeRef({ cssText:'border:1px solid var(--border);border-radius:10px;background:#fafafc;padding:8px;max-height:48vh;overflow:auto;display:grid;place-items:center'}) }, [
            reactElement('img',{ src: previewSrc, alt: notation.value,ref:nativeRef({ cssText:'max-width:100%;height:auto;display:block'}) })
          ]),
          reactElement('div',{ className:'ws-row',ref:nativeRef({ cssText:'justify-content:flex-end;gap:8px'}) }, [
            reactElement('button',{ type: 'button', className:'btn', onClick: () => closeDialog(dialog) }, WS.t('Close', 'Chiudi', '关闭')),
            reactElement('button',{
              type: 'button',
              className:'btn',
              onClick: async () => {
                try {
                  const blob = await svgToPngBlob(currentSvg(), 2);
                  if (signal.aborted) return;
                  downloadBlob(`${fileBaseName()}-${notation.value}.png`, blob);
                  ui.toast(WS.t('Exported PNG', 'PNG esportato', '已导出 PNG'), 'ok');
                } catch {
                  ui.toast(WS.t('PNG export failed', 'Esportazione PNG non riuscita', '导出 PNG 失败'), 'err');
                }
              }
            }, WS.t('Download PNG', 'Scarica PNG', '下载 PNG')),
            reactElement('button',{
              type: 'button',
              className:'btn btn--primary',
              onClick: () => {
                io.download(`${fileBaseName()}-${notation.value}.svg`, currentSvg(), 'image/svg+xml');
                ui.toast(WS.t('Exported SVG', 'SVG esportato', '已导出 SVG'), 'ok');
              }
            }, WS.t('Download SVG', 'Scarica SVG', '下载 SVG'))
          ])
        ]);
      });
      const destroy = () => { signal.removeEventListener('abort', destroy); mountRoot(null, dialog); dialog.remove(); };
      dialog.onclose = destroy;
      signal.addEventListener('abort', destroy, { once: true });
      document.body.append(dialog);
      mountRoot(reactElement(app,null), dialog);
      showDialog(dialog);
    }
    async function importJson() {
      // Room imports already compare the captured generation and ER revision
      // before writing a recovery point. Preserve the room-specific diagnostic.
      const target=live.importTarget()
      const approve=target.shared?()=>root.isConnected:guardEdit('replace',()=>state.model,ui,root)
      const expired=()=>signal.aborted||!target.current()
      let file
      try {
        file=await io.pickFile('.json,.er,.nkdb,.deepdb,application/json')
      }catch{
        if(!signal.aborted)ui.toast(WS.t('Could not read the file','Impossibile leggere il file','无法读取文件'),'err')
        return
      }
      if(!file||expired()||!approve())return
      let imported:Model
      try {
        const raw=JSON.parse(file.text)
        if(target.shared){
          // Project archives may contain other tools. Only a normalized ER
          // model, never the archive or local workspace metadata, may be shared.
          imported=importModel(raw,normalize,WS.check)
        }else{
          const source=adaptModel(isRecord(raw)&&isRecord(raw.data)?raw.data.er??raw:raw)
          if(!isRecord(source)||Array.isArray(source.collections)||source.root||
            !(Array.isArray(source.entities)||Array.isArray(source.relationships)))throw Error('ER')
          WS.check(source)
          imported=normalize(source)
        }
        if(/^Imported/.test(String(imported.name)))imported.name=file.name.replace(/\.(json|er|nkdb|deepdb)$/i,'')
      }catch{
        ui.toast(WS.t('Select a valid ER model','Seleziona un modello ER valido','请选择有效的 ER 模型'),'err')
        return
      }
      await applyImportedER(target, imported, file.name)
    }
    async function applyImportedER(target:ReturnType<typeof live.importTarget>,imported:Model,name:string) {
      const expired=()=>signal.aborted||!target.current()
      if(expired())return
      const approve=target.shared?()=>root.isConnected:guardEdit('replace',()=>state.model,ui,root)
      if(target.shared || allNodes().length){
        const message=target.shared?WS.t(
          'Replace the shared ER diagram for everyone? A recovery point will be saved first. The other tools stay unchanged.',
          'Sostituire il diagramma ER per tutti? Prima verrà salvato un punto di ripristino. Gli altri strumenti restano invariati.',
          '替换所有成员的共享 ER 图？将先保存恢复点，其他三个工具的内容保持不变。'
        ):'导入新模型会替换当前画布内容。确定继续？'
        if(!await ui.confirm({title:'导入模型',message,okLabel:'导入',danger:true})||expired())return
      }
      if(!approve())return
      if(target.shared){
        try {
          const saved=await target.apply(imported)
          if(expired())return
          state.selected=state.selectedAttr=null
          state.linkFrom=state.linking=null
          attrLayoutCache=Object.create(null)
          isaDrafts.clear()
          refresh({synced:true})
          fitView()
          if(!saved){
            ui.toast(WS.t('Imported. Local checkpoint failed, retry Save.','Importato. Salvataggio locale non riuscito, riprova.','已导入，本地检查点保存失败，请重试保存。'),'warn')
            return
          }
        }catch(error){
          if(expired())return
          const reason=error instanceof Error?error.message:''
          ui.toast(reason==='Room history full'||reason==='Recovery point unavailable'
            ?WS.t('Import cancelled. Cannot save a recovery point.','Importazione annullata. Impossibile salvare un punto di ripristino.','无法保存恢复点，已取消导入。')
            :reason==='ER changed'||reason==='Room unavailable'
              ?WS.t('The shared diagram changed or is syncing. Review it and retry.','Diagramma modificato o in sincronizzazione. Verifica e riprova.','共享图已变化或正在同步，请核对后重试。')
              :WS.t('Check the ER file and room connection','Verifica il file ER e la connessione alla stanza','请检查 ER 文件和房间连接'),'err')
          return
        }
      }else{
        attrLayoutCache=Object.create(null)
        isaDrafts.clear()
        pushNow()
        state.model=imported
        pushHistory()
        state.selected=state.selectedAttr=null
        state.linkFrom=state.linking=null
        refresh()
        later(fitView,30)
      }
      ui.toast('已导入：'+name,'ok')
    }
    function newModel() {
      const target=live.importTarget()
      if(target.shared)return applyImportedER(target,normalize(emptyModel()),WS.t('Blank ER','ER vuoto','空白 ER 图'))
      const approve=guardEdit('reset',()=>state.model,ui,root)
      const go = function () {
        if(signal.aborted||!target.current()||!approve())return
        attrLayoutCache = Object.create(null);
        isaDrafts.clear();
        pushNow()
        state.model=emptyModel()
        pushHistory()
        state.selected = null; state.selectedAttr = null;
        state.linkFrom = null; state.linking = null;
        state.view = { x: 40, y: 30, s: 1 };
        applyView();
        refresh();
      };
      if (allNodes().length) ui.confirm({ title: '新建模型', message: '当前模型尚未保存的修改会丢失。确定新建空白模型？', okLabel: '新建', danger: true }).then(function (ok) { if (ok) go(); });
      else go();
    }

    /* ---------- 画布交互 ---------- */
    // Resolve against the same canvas hit index as the click. Only search the
    // extra six-pixel halo on small models; never scan a large scene per move.
    const ring=document.createElement('i')
    ring.className='nk-link-ring'
    ring.ariaHidden='true'
    const ink=linkInk(canvasEl,signal)
    function removeRing(){ring.remove();ink.clear()}
    canvasEl.addEventListener('contextmenu',e=>{
      if(!state.linking)return
      e.preventDefault();e.stopImmediatePropagation();cancelLink()
    },{signal,capture:true})
    canvasEl.addEventListener('pointerleave',removeRing,{signal})
    signal.addEventListener('abort',removeRing,{once:true})
    function linkTarget(e:PointerEvent){
      if(!state.linking||!state.linkFrom||!(e.target instanceof Element)||
         !canvasEl.contains(e.target)||e.target.closest('button,a,input,select,textarea,[data-act],[contenteditable]'))return
      const hit=nkHits.resolve(canvasEl,e)?.el||e.target
      const node=hit.closest<HTMLElement>('[data-node]')
      if(hit.closest('[data-attr-node]')||node&&node.dataset.ntype!=='entity')return
      const sourceId=state.linkFrom.id
      const from=state.linking==='part'?getRel(sourceId):undefined
      if(state.linking==='part'&&!from)return
      let nearest=6/state.view.s,result:{id:string,x:number,y:number,w:number,h:number}|undefined
      const bounds=canvasEl.getBoundingClientRect()
      const x=(e.clientX-bounds.left-state.view.x)/state.view.s,y=(e.clientY-bounds.top-state.view.y)/state.view.s
      const one=node&&getEntity(node.dataset.node!)
      if(!one&&(heavyScene()||state.model.entities.length>180))return
      for(const ent of one?[one]:state.model.entities){
        const {w,h}=nkSize.size('entity',clipLabel(ent.name,14))
        const dist=Math.hypot(Math.max(ent.x-x,0,x-ent.x-w),Math.max(ent.y-y,0,y-ent.y-h))
        if(ent.id===sourceId||!one&&dist>nearest||from&&from.participants.filter(p=>p.entityId===ent.id).length>=2)continue
        nearest=dist
        result={id:ent.id,x:ent.x,y:ent.y,w,h}
      }
      return result
    }
    function pointerDown(e:PointerEvent) {if(drag||attrDrag||pan)return;
        if(e.button===0&&state.linking&&state.linkFrom){
          const match=linkTarget(e)
          if(match){removeRing();resolveLink('entity',match.id);return}
        }
        const start=nkPointer.down(e,{menuEl,edgeMenuEl,canvasEl,state,hideNodeMenu,hideEdgeMenu,resolveLink,cancelLink,
          toast:(...args)=>ui.toast(...args),t:WS.t,findAttrModel,getNode,fieldBox,ownerCentre,live});
        if(start)({drag=null,attrDrag=null,pan=null}=start);}
    function pointerMove(e:PointerEvent) {
        if(state.linking&&state.linkFrom){
          const ref=state.linkFrom,node=getNode(ref.ntype,ref.id)
          if(!node||!canvasEl.contains(e.target as Node)){removeRing();return}
          const target=linkTarget(e)
          const b=canvasEl.getBoundingClientRect(),v=state.view
          const pointer={x:(e.clientX-b.left-v.x)/v.s,y:(e.clientY-b.top-v.y)/v.s}
          ink.draw(v,{x:node.x,y:node.y,...nkSize.size(ref.ntype,clipLabel(node.name,14))},pointer,target,state.linking==='part')
          if(!target)ring.remove()
          else{
            if(!ring.isConnected)worldEl.append(ring)
            Object.assign(ring.style,{width:target.w+'px',height:target.h+'px',transform:'translate('+target.x+'px,'+target.y+'px)'})
          }
        }
        if(!nkPointer.owns(e,drag||attrDrag||pan))return;
        if(nkInteraction.move(e,state.view,drag,attrDrag,pan,drawnAttrs,applyView,board.guides)){
        if(drag)board.track(drag.el,drag.model.x,drag.model.y)
        if(pendingFrame!==undefined)return
        const gesture=drag||attrDrag
        pendingFrame=requestAnimationFrame(()=>{
          pendingFrame=undefined
          if(!gesture||gesture!==(drag||attrDrag))return
          if(signal.aborted)return;
          if(drag&&ownerDrag(drag)&&raster?.moveEntity(drag,state.model,attrLayoutCache,drawnAttrs,board.config,paintEdges.moveCard,clipLabel,markField))board.paint();
          else drawEdges()
          if(drag||attrDrag)raster?.flushDrag()
        });
      }}
    function pointerUp(e:Event) {if(!nkPointer.owns(e,drag||attrDrag||pan))return;
        // up() already repaints authoritative geometry for every moved
        // gesture. Never rebuild it a second time from a stale RAF callback.
        cancelDragFrame()
        const d=drag,a=attrDrag,p=pan;board.guides.clear();
        drag=attrDrag=pan=null;
        nkPointer.up(e,d,a,p,{menuEl,canvasEl,state,hideNodeMenu,hideEdgeMenu,getNode,findAttrModel,live,
          select:(ntype,id,attrId)=>{
            // Dragging an attribute only updates coordinates; never flash or switch the right inspector.
            if(a?.moved)return
            select(ntype,id,attrId)
          },showNodeMenu,save:()=>{dirty=true;pushNow()},drawEdges,renderNodes,applyView});}
    function inlineRename(span:HTMLElement|null,old:string,apply:(value:string)=>void) {nkInteraction.rename(span,old,apply,live,()=>{dirty=true;pushNow();refresh({synced:true})});}
    layoutEvents.doubleClick=e=>{
      if(!(e.target instanceof Element)||e.defaultPrevented||state.linking)return
      const heading=e.target.closest<HTMLElement>('.outline-item,.nk-inspector-head strong')
      if(!heading)return
      const item=heading.closest<HTMLElement>('.outline-item')
      const id=item?.dataset.id||state.selected?.id,kind=item?.dataset.ntype||state.selected?.ntype
      const label=item?.querySelector<HTMLElement>('.oi-name')||heading
      const node=id&&kind?getNode(kind,id):undefined
      if(node&&kind){
        e.stopPropagation()
        inlineRename(label,node.name,value=>{node.name=value})
      }
    }
    function dblClick(e:MouseEvent) {if(!(e.target instanceof Element)||e.defaultPrevented||state.linking||e.target.closest<HTMLElement>('[contenteditable=true]'))return;
        const el=nkHits.resolve(canvasEl,e)?.el||e.target;
        const attr=el.closest<HTMLElement>('[data-attr-node]');
        const node=el.closest<HTMLElement>('[data-node]');
        const model=attr?findAttrModel(attr.dataset.attrId!):node&&getNode(node.dataset.ntype!,node.dataset.node!);
        const anchor=attr||node
        const title=anchor&&nkNodes.editableTitle(nodesEl,anchor)
        if(model&&title instanceof HTMLElement)inlineRename(title,model.name,v=>model.name=v);}
    function wheel(e:WheelEvent) {
      if(e.target instanceof Element&&e.target.closest('#erEdgeMenu,#erMenu'))return
      e.preventDefault();
      if(!e.deltaY||drag||attrDrag||pan)return
      const {stepped,factor}=wheelStep(e)
      zoomAt(factor,e.clientX,e.clientY,stepped)
    }

    /* ---------- 绑定 ---------- */
    function bindInputs(e:Event) {
      if(!(e.target instanceof Element))return;
      const t = e.target.closest<HTMLInputElement>('[data-bind]');
      if (!t) return;
      let spec;
      try { spec = JSON.parse(t.getAttribute('data-bind')||''); } catch (err) { return; }
      let value;
      if (t.type === 'checkbox') value = t.checked;
      else value = t.value;
      const isTextTyping = e.type === 'input' && t.tagName === 'INPUT' && t.type === 'text';
      applyBind(spec, value, isTextTyping);
    }
    function applyBind(spec:Bind,value:string|boolean,isTextTyping:boolean) {
      if (spec.t === 'entity') {
        const ent = getEntity(spec.id);
        if (!ent) return;
        if (spec.f === 'weak') ent.weak = !!value;
        else ent.name = String(value);
      } else if (spec.t === 'relationship') {
        const rel = getRel(spec.id);
        if (!rel) return;
        if (spec.f === 'identifying') rel.identifying = !!value;
        else if (spec.f === 'mapping') {
          const v = String(value);
          if (v === 'fk-first' || v === 'fk-second' || v === 'merge') rel.mapping = v;
          else delete rel.mapping;
        } else if (spec.f === 'onDelete') {
          const v = String(value);
          if (v) rel.onDelete = v;
          else delete rel.onDelete;
        } else if (spec.f === 'onUpdate') {
          const v = String(value);
          if (v) rel.onUpdate = v;
          else delete rel.onUpdate;
        } else rel.name = String(value);
      } else if (spec.t === 'attr') {
        const owner = spec.owner === 'entity' ? getEntity(spec.ownerId) : getRel(spec.ownerId);
        if (!owner) return;
        const a = findAttrById(owner,spec.attrId);
        if (!a) return;
        if (spec.f === 'key') {
          if (value) {
            if (a.children && a.children.length) {
              if (typeof ui !== 'undefined') ui.toast(WS.t('Use leaf subattributes as key members','Usa i sottoattributi foglia come componenti chiave','有子属性的属性不能直接作为主键，请勾选子属性的 PK'), 'warn');
              return;
            }
            if (a.multi) {
              ui.toast(WS.t('Multivalued attributes cannot be part of the primary key','Gli attributi multivalore non possono far parte della chiave primaria','多值属性不能作为主键的一部分'), 'warn');
              return;
            }
            if (a.derived && !a.derived.stored) {
              ui.toast(WS.t('Virtual derived attributes cannot be part of the primary key','Gli attributi derivati virtuali non possono far parte della chiave primaria','虚拟派生属性不能作为主键的一部分'), 'warn');
              return;
            }
            if (spec.owner !== 'entity' && !a.nocard && (a.min ?? 0) === 0) {
              ui.toast(WS.t('Relationship key attributes must be required (1,1)','Gli attributi chiave della relazione devono essere obbligatori (1,1)','关系键属性必须为必填 (1,1)'), 'warn');
              return;
            }
          }
          a.key = !!value;

        } else if (spec.f === 'multi' || spec.f === 'composite') {
          a[spec.f] = !!value;
          if (spec.f === 'multi' && a.multi) {
            a.key = false;
            a.partial = false;
          }
        }
        else if (spec.f === 'type') a.type = String(value);
        else a.name = String(value);
      } else if (spec.t === 'child') {
        const owner = spec.owner === 'entity' ? getEntity(spec.ownerId) : getRel(spec.ownerId);
        if (!owner) return;
        const a = findAttrById(owner,spec.attrId);
        if (!a) return;
        const c = a.children?.find(function (x) { return x.id === spec.childId; });
        if (!c) return;
        if (spec.f === 'key') {
          if (value) {
            let multiAncestor = !!a.multi;
            let cur = parentField(owner.attributes, a.id);
            let guard = 0;
            while (!multiAncestor && cur && guard++ < 64) {
              if (cur.multi) multiAncestor = true;
              cur = parentField(owner.attributes, cur.id);
            }
            if (spec.owner !== 'entity') {
              ui.toast(WS.t('Relationships do not have entity primary keys','Le relazioni non hanno chiavi primarie di entità','关系没有实体主键'), 'warn');
              return;
            }
            if (c.children?.length || c.composite) {
              ui.toast(WS.t('Use leaf subattributes as key members','Usa i sottoattributi foglia come componenti chiave','请使用叶子子属性作为主键成员'), 'warn');
              return;
            }
            if (c.multi || multiAncestor) {
              ui.toast(WS.t('Multivalued attributes cannot be part of the primary key','Gli attributi multivalore non possono far parte della chiave primaria','多值属性不能作为主键的一部分'), 'warn');
              return;
            }
            if (c.derived && !c.derived.stored) {
              ui.toast(WS.t('Virtual derived attributes cannot be part of the primary key','Gli attributi derivati virtuali non possono far parte della chiave primaria','虚拟派生属性不能作为主键的一部分'), 'warn');
              return;
            }
          }
          c.key = !!value;

        } else if (spec.f === 'type') c.type = String(value);
        else c.name = String(value);
      } else if (spec.t === 'part') {
        const rel = getRel(spec.relId);
        if (!rel) return;
        const p = rel.participants.find(function (x) { return x.id === spec.pid; });
        if (!p) return;
        if(spec.f==='min'||spec.f==='max'){
          const range=bounds(spec.f==='min'?String(value):String(p.min),spec.f==='max'?String(value):p.max)
          if(!range){ui.toast('0 ≤ min ≤ max','warn');renderInspector();return}
          Object.assign(p,range)
        }
        else if (spec.f === 'entityId') p.entityId = String(value);
        else p.role = String(value);
      } else if (spec.t === 'isa') {
        const isa = getIsa(spec.id);
        if (!isa) return;
        if (spec.f === 'preset') {
          const parts = String(value).split(',');
          isa.totality = parts[0] === 'p' ? 'p' : 't';
          isa.exclusivity = parts[1] === 'o' ? 'o' : 'e';
        } else if (spec.f === 'totality') isa.totality = String(value) === 'p' ? 'p' : 't';
        else if (spec.f === 'exclusivity') isa.exclusivity = String(value) === 'o' ? 'o' : 'e';
        else if (spec.f === 'name') isa.name = String(value);
        else isa.parentId = value ? String(value) : null;
      }
      schedulePush();
      live.update(isTextTyping);
      if (isTextTyping) {
        renderNodes();
        drawEdges();
        renderOutline();
        clearTimeout(schemaTimer);
        schemaTimer = setTimeout(function () {
      if (!__EXAM__) {
          rebuildOutputs();
          renderChecks();
          renderSchema();
      }
          saveDraft();
        }, 180);
      } else {
        clearTimeout(schemaTimer);
        refresh({ keepInspector: spec.t !== 'isa' && spec.f !== 'weak' && spec.f !== 'identifying' && spec.f !== 'mapping' });
      }
    }

    function command(act:string,btn:HTMLElement) {return nkCommands.er(act,btn,{ui,state,canvasEl,live,history,DDB,io,root,nodesEl,resetLayout:()=>{attrLayoutCache=Object.create(null)},addAttribute,addAttributeFromSelection,addChild,addEntity,addParticipant,addRelationship,autoLayout,cancelLink,centerNode,commitChange,delAttribute,delChild,delIsaChild,delNode,delParticipant,drawEdges,exportJson,exportPng,exportSvg,findAttrById,findAttrModel,fitView:(scale?:number)=>fitView(scale,act==='zoom-fit'),fkIsIdentifying,getEntity,getIsa,getNode,getRel,hideEdgeMenu,hideNodeMenu,importJson,inlineRename,keyAttrList,newModel,openModal,pruneEmptyIsas,pushNow,redo,refresh,removeIsa,renderInspector,saveModel,select,sendToTranslater,showCardMenu,startLink,uid,undo,zoomAt:factor=>zoomAt(factor,undefined,undefined,true),fileBaseName,...(__EXAM__ ? {} : {sampleModel,applySample:(model:Model)=>applyImportedER(live.importTarget(),model,model.name),schemaSqlOf,schemaTextOf,getSqlDialect:()=>sqlDialect,setSqlDialect:(d:string)=>{if(SQL_DIALECTS.includes(d)){sqlDialect=d;try{sessionStorage.setItem('nkdb:er-dialect',d)}catch{}renderSchema()}},sendToNoer,analyzeIsaStrategy:(window as Window&{ERSCHEMA?:typeof ERSCHEMA}).ERSCHEMA?.analyzeIsaStrategy,previewIsaStrategy:(id:string,s:IsaStrategy)=>{isaDrafts.set(id,s)},clearIsaDraft:(id:string)=>{isaDrafts.delete(id)},isaDraftStrategy:(id:string)=>isaDrafts.get(id)})})}
    function addChild(ownerKind:string,ownerId:string,attrId:string) {const change=nkFields.editAttribute(state.model,ownerKind,ownerId,attrId,undefined,true,live.suffix,uid,util.uniqueName)
          if(!change)return;state.selectedAttr=change.selected;dirty=true;pushNow();refresh({synced:true})

          if(change.first)ui.toast(WS.t('Subattribute added; "'+change.first+'" is now a composite attribute','Sottoattributo aggiunto; "'+change.first+'" è ora un attributo composto','已添加子属性，“'+change.first+'”现在是复合属性'))}
    function delChild(ownerKind:string,ownerId:string,attrId:string,childId:string,source?:HTMLElement) {
      delAttribute(ownerKind,ownerId,attrId,childId,source)
    }
    function addParticipant(relId:string) {const rel=getRel(relId);if(!rel)return
        const occ=nkMutations.participate(state.model.entities,rel,uid)
        if(occ<0)return ui.toast('没有可添加的实体了','warn')
        commitChange();refresh();if(occ===1)ui.toast('已添加自反参与端，建议在右侧设置角色名')}
    function delParticipant(relId:string,pid:string) {
      const rel = getRel(relId);
      if (!rel) return;
      rel.participants = rel.participants.filter(function (p) { return p.id !== pid; });
      dirty = true; pushNow(); refresh();
    }
    /* 删除整个泛化：子实体自动变回普通实体 */
    function isaWouldCycle(childId:string,parentId:string) {return nkMutations.cycle(state.model.isas,childId,parentId)}

    function removeIsa(isaId:string) {
      const isa = getIsa(isaId);
      if (!isa) return;
      nkMutations.remove(state.model, 'isa', isaId);
      if (state.selected && state.selected.ntype === 'isa' && state.selected.id === isaId) {
        state.selected = null;
        state.selectedAttr = null;
      }
      hideEdgeMenu(true);
      hideNodeMenu(true);
      commitChange();
      refresh();
      ui.toast('泛化已删除，实体已恢复为普通实体');
    }

    function delIsaChild(isaId:string,childId:string) {
      const isa = getIsa(isaId);
      if (!isa) return;
      isa.childIds = isa.childIds.filter(function (c) { return c !== childId; });
      pruneEmptyIsas();
      commitChange(); refresh();
    }

    function onClick(e:MouseEvent) {
      if(e.target instanceof Element&&e.target.closest('[contenteditable=true]'))return
      if(!(e.target instanceof Element))return;
        if(!state.linking&&canvasEl.contains(e.target)&&!edgeMenuEl.contains(e.target)){
          const hit=nkHits.resolve(canvasEl,e)
          if(hit?.kind==='isa'&&hit.isaId){
            select('isa',hit.isaId,null)
            showIsaMenu(hit.isaId,new DOMRect(e.clientX,e.clientY,1,1))
            return
          }
          if(hit?.kind==='key'&&hit.anchor){
            toggleCpkPop(hit.anchor)
            return
          }
        }
      if (menuEl && !menuEl.hidden && !e.target.closest<HTMLElement>('#erMenu') && !e.target.closest<HTMLElement>('[data-node]') && !e.target.closest<HTMLElement>('.isa-label')) {
        hideNodeMenu(true);
      }
      if (edgeMenuEl && !edgeMenuEl.hidden && !e.target.closest<HTMLElement>('#erEdgeMenu') && !e.target.closest<HTMLElement>('[data-act="edit-card"]') && !e.target.closest<HTMLElement>('.isa-label')) {
        hideEdgeMenu(true);
      }
      const tabBtn = e.target.closest<HTMLElement>('#erTabs .tab');
      if (tabBtn) { setTab(tabBtn.dataset.tab!); return; }
      const isaLabel = e.target.closest<HTMLElement>('.isa-label');
      if (isaLabel) {
        select('isa', isaLabel.dataset.node!, null);
        showIsaMenu(isaLabel.dataset.node!, isaLabel.getBoundingClientRect());
        return;
      }
      const actBtn = e.target.closest<HTMLElement>('[data-act]');
      if (!actBtn) return;
      const act = actBtn.dataset.act;
      if (!act) return;
      if (actBtn.tagName === 'SELECT') return;
      if (act === 'export-notation-svg') { openNotationExportModal(); return; }
      command(act, actBtn);
    }

    nkBindEditorKeys(root,{delete:()=>{if(state.selected)deleteSelected()}})
    function onKeyDown(e:KeyboardEvent) {
      if(e.isComposing||e.keyCode===229||e.defaultPrevented||e.altKey||root.inert||dialogOpen())return
      if (!root.isConnected || !root.offsetParent) return;
      if (util.inField(e)) return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); redo(); return; }
      if (k === 'delete' || k === 'backspace') { if (state.selected) { e.preventDefault(); deleteSelected(); } return; }
      if (k === 'escape') {
        if (state.linking) { cancelLink(); return; }
        if (edgeMenuEl && !edgeMenuEl.hidden) { hideEdgeMenu(true); return; }
        if (menuEl && !menuEl.hidden) { hideNodeMenu(true); return; }
        select(null);
        return;
      }
    }

    canvasEl.addEventListener('pointerdown', pointerDown);
    window.addEventListener('pointermove', pointerMove);
    window.addEventListener('pointerup', pointerUp);
    window.addEventListener('pointercancel', pointerUp);window.addEventListener('blur', pointerUp);
    canvasEl.addEventListener('dblclick', dblClick);
    canvasEl.addEventListener('wheel', wheel, { passive: false });
    // Native change commits text on blur. React onChange would also fire during IME input.
    root.addEventListener('change', function (e) {
      const sel=e.target instanceof HTMLSelectElement&&e.target.matches('[data-act]')?e.target:null;
      if (sel) { command(sel.getAttribute('data-act')!, sel); return; }
      bindInputs(e);
    },{signal});
    document.addEventListener('keydown', onKeyDown);
    function onLangChange() {
      impacts?.hide()
      if (!__EXAM__) {
      rebuildOutputs();
      }
      renderOutline();
      renderNodes();
      drawEdges();
      if (!__EXAM__) {
      renderChecks();
      renderSchema();
      }
      renderInspector();
    }
    watchLanguage(onLangChange,signal)

    /* ---------- 启动 ---------- */
    if (loadDraft()) history.reset();
    const sessionRoom=(DDB as Runtime & {room:{active:boolean,guest:boolean}}).room
    if(!sessionRoom?.active&&!sessionRoom?.guest)history.resume?.(WS.id+':er',normalize)
    WS?.beginModel('er', state.model);
    // Keep the draft and history intact but skip personal geometry, canvas
    // and inspector work while an invited guest waits for the room snapshot.
    function paintPersonal(){
      deferredPaint=false
      applyView()
      refresh()
      updateToolbar()
      const initialModel=state.model
      if(initialModel.entities.length||initialModel.relationships.length){
        // A late fit must not change the world-to-pointer mapping once users
        // have taken control, even if they have already released the pointer.
        let touched=false
        const takeControl=()=>{touched=true}
        const inputs=['pointerdown','wheel','keydown']
        for(const type of inputs)root.addEventListener(type,takeControl,{capture:true,passive:true,signal})
        later(()=>{
          for(const type of inputs)root.removeEventListener(type,takeControl,true)
          if(!touched&&!drag&&!attrDrag&&!pan&&!live.guest&&initialModel===state.model&&
             (!state.view.s||state.view.s===1))fitView()
        },60)
      }
    }
    if(live.guest){
      deferredPaint=true
      root.inert=true
    }else paintPersonal()

    root.addEventListener("ddb:invite", live.join,{signal});
    const captureReport=()=>{
      if(!root.isConnected||live.guest||!state.model.entities.length)return;
      if(location.hash!=='#/tools/report'&&location.hash!=='#/tools/projects')return;
      clearTimeout(draftTimer);draftTimer=undefined;
      DDB.draft.save('er',{model:state.model,view:lens.snapshot()});
      WS.reportSvg={signature:JSON.stringify(state.model),src:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(buildStandaloneSvg().svg)};
    };
    window.addEventListener('hashchange',captureReport,true);
    live.join();

    /* 触屏双指缩放（手机 / 平板） */
    const removePinch = (function () {
      const pts = new Map<number,Point>();
      let active = false, startDist = 0, startS = 1, startVX = 0, startVY = 0;
      let startMid = { x: 0, y: 0 }, swallowUntil = 0;
      function midPoint(r:DOMRect) {
        const list = Array.from(pts.values());
        return { x: (list[0].x + list[1].x) / 2 - r.left, y: (list[0].y + list[1].y) / 2 - r.top };
      }
      function down(e:PointerEvent) {
        if(e.pointerType!=='touch'||!(e.target instanceof Element)||!canvasEl.contains(e.target)||
           e.target.closest('.nk-map,#erMenu,#erEdgeMenu,input,textarea,select,[contenteditable=true]'))return
        pts.set(e.pointerId, { x:e.clientX, y:e.clientY })
        if(pts.size!==2)return
        // The second finger owns the gesture. Release the first finger's drag
        // lease or pan before group selection can intercept the pinch.
        board.cancelGesture()
        if(drag||attrDrag)pointerUp(new PointerEvent('pointercancel',{pointerId:(drag||attrDrag)!.pointerId}))
        if(pan){pan=null;canvasEl.classList.remove('panning')}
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
        const ns = Math.max(0.2, Math.min(2.4, startS * (d / startDist)));
        const wx = (startMid.x - startVX) / startS;
        const wy = (startMid.y - startVY) / startS;
        state.view.s = ns;
        state.view.x = m.x - wx * ns;
        state.view.y = m.y - wy * ns;
        // A pinch only changes the camera. Reuse world geometry and worker slots.
        applyView();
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
      function cancelPinch(){active=false;pts.clear()}
      window.addEventListener('blur',cancelPinch,{signal})
      window.addEventListener('pointerdown', down, true);
      window.addEventListener('pointermove', move, { passive: false, capture: true });
      window.addEventListener('pointerup', up, true);
      window.addEventListener('pointercancel', up, true);
      canvasEl.addEventListener('click', swallowClick, true);
      return function () {
        window.removeEventListener('pointerdown', down, true);
        window.removeEventListener('pointermove', move, true);
        window.removeEventListener('pointerup', up, true);
        window.removeEventListener('pointercancel', up, true);
        canvasEl.removeEventListener('click', swallowClick, true);
      };
    })();
    return function unmount() {
      listeners.abort();
      cancelAnimationFrame(focusFrame);
      window.removeEventListener('nkdb:focus',focusResult);
      releaseDraftListeners();
      window.removeEventListener('hashchange',captureReport,true);
      root.removeEventListener("ddb:invite", live.join);
      live.stop();
      document.fonts?.removeEventListener("loadingdone",updateFontGeometry);board?.destroy();nodeSheet?.destroy();
      raster?.destroy();
      panels?.destroy();
      zoomControl?.destroy();
      if (removePinch) removePinch();
      hideNodeMenu(false)
      hideEdgeMenu(false)
      hideCpkPop(false);
      document.removeEventListener('pointerdown', onCpkPointerDown, true);
      document.removeEventListener('keydown', onCpkKeyDown);
      window.removeEventListener('wheel', onCpkWheel, { capture: true });
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointermove', pointerMove);
      window.removeEventListener('pointerup', pointerUp);
      window.removeEventListener('pointercancel', pointerUp);window.removeEventListener('blur', pointerUp);
      clearTimeout(histTimer);
      clearTimeout(draftTimer);draftTimer=undefined;
      clearTimeout(schemaTimer);
      mountRoot(null,root);
    };
  }
