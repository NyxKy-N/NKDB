// The root web distribution still uses its own renderers. Only the staged v4
// controllers import the Vue views. Fail the build if a controller API moves.
import {createRequire} from 'node:module'
import {compile} from '@vue/compiler-dom'
import {readFileSync,writeFileSync} from 'node:fs'
const {parse}=createRequire(new URL('../desktop/package.json',import.meta.url))('acorn')
// Compile the same four tool layouts used by the static distribution. Only
// literal HTML, built-in icons and the mode flag are accepted as input.
function template(expr,icons){
  if(expr.type==='Literal'&&typeof expr.value==='string')return expr.value
  if(expr.type==='BinaryExpression'&&expr.operator==='+')return template(expr.left,icons)+template(expr.right,icons)
  if(expr.type==='MemberExpression'&&expr.object.name==='ER_ICONS'&&icons.has(expr.property.name))return icons.get(expr.property.name)
  if(expr.type==='ConditionalExpression'&&expr.test.name==='isFull')return "{{isFull?'FULL':'BASIC'}}"
  throw Error('Unsupported tool template node '+expr.type)
}
export function mountViews(out,exam){
  const modules=new Map()
  const menu='{canvasEl,edgeMenuEl,menuEl,ui,EDGE_POP,hideNodeMenu,hideEdgeMenu}'
  const commands={
    er:`return nkCommands.er(act,btn,{ui,state,canvasEl,live,history,DDB,io,root,nodesEl,resetLayout:()=>{attrLayoutCache={}},addAttribute,addAttributeFromSelection,addChild,addEntity,addParticipant,addRelationship,autoLayout,cancelLink,centerNode,commitChange,delAttribute,delChild,delIsaChild,delNode,delParticipant,drawEdges,exportJson,exportPng,exportSvg,findAttrById,findAttrModel,fitView,fkIsIdentifying,getEntity,getIsa,getNode,getRel,hideEdgeMenu,hideNodeMenu,importJson,inlineRename,keyAttrList,newModel,openModal,pruneEmptyIsas,pushNow,redo,refresh,removeIsa,renderInspector,saveModel,select,sendToTranslater,showCardMenu,startLink,uid,undo,zoomAt${exam?'':',fileBaseName,sampleModel,schemaSqlOf,schemaTextOf'}})`,
    noer:`return nkCommands.noer(act,el,{ui,state,canvasEl,history,addChild,addCollection,addField,autoLayout,centerCol,deleteCollection,deleteField,emptyModel,exportJSON,fitView,importJSON,open,redo,refresh,save,setRefMode,undo,zoomAt${exam?'':',$,normalize,sampleModel,updateToolbar'}})`,
    ra:`return nkCommands.ra(act,el,{ui,state,canvasEl,history,addOp,applyView,deleteNode,emptyModel,everyNode,exportJSON,fitView,importJSON,open,pushNow,redo,refresh,save,scrollSelectedIntoView,undo,zoomAt${exam?'':',$,copyExpr,exportExpr,renderExpr,sampleModel,setTab'}})`,
  }
  const updates={
    er:{
      command:commands.er,
      ...(exam?{}:{schemaGroupKey:null,schemaGroupByFk:null,schemaTextOf:'return nkSchemaExport.schemaTextOf(schema)',schemaSqlOf:'return nkSchemaExport.schemaSqlOf(schema)'}),
      hideNodeMenu:'nkMenus.hide(menuEl,animate,ui,EDGE_POP)',
      hideEdgeMenu:'nkMenus.hide(edgeMenuEl,animate,ui,EDGE_POP)',
      placeMenu:null,
      showCpkPop:'hideCpkPop(false);cpkPop=nkMenus.keys(chip,cpkTexts,ui,CPK_POP)',
      showCardMenu:`nkMenus.card(${menu},relId,pid,rect,getRel(relId)?.participants.find(p=>p.id===pid))`,
      showIsaMenu:`const isa=getIsa(isaId);if(isa)nkMenus.isa(${menu},isaId,rect,isaConstraint(isa))`,
      showNodeMenu:`const anchor=ntype==='isa'?[...overlayEl.querySelectorAll('.isa-label')].find(x=>x.dataset.node===id):nodeById.get(id);
        nkMenus.node(${menu},ntype,id,anchor||null,!!getNode(ntype,id))`,
      isaConstraint:'return nkIsa.constraint(isa)',
      exportJson:"nkExport.json(io,fileBaseName(),state.model);ui.toast('已导出 JSON','ok')",
      buildStandaloneSvg:'return nkExport.build({state,board,edgesEl,overlayEl,computeGeo,layoutAttrs,ownerKeyStats,externalIdRelIds,esc,clipLabel,allNodes})',
      exportSvg:"return nkExport.image('svg',fileBaseName(),!allNodes().length,buildStandaloneSvg,io,ui,board.config)",
      exportPng:"return nkExport.image('png',fileBaseName(),!allNodes().length,buildStandaloneSvg,io,ui,board.config)",
      normalizeSelection:'nkRecords.normalize(state,getNode)',
      deleteSelected:'nkRecords.remove(state,getNode,delNode,delAttribute,delChild)',
      allNodes:'return nkRecords.all(state.model)',
      findAttrModel:'return nkRecords.find(state.model,id)||null',
      paintSelection:'nkInteraction.paint(state,nodeById,attrElements,overlayEl);',
      select:'nkInteraction.select(state,ntype,id,attrId);paintSelection();renderOutline();renderInspector();updateToolbar();',
      dblClick:`if(e.defaultPrevented||state.linking||e.target.closest('[contenteditable=true]'))return;
        const el=nkHits.resolve(canvasEl,e)?.el||e.target;
        const attr=el.closest('[data-attr-node]');
        const node=el.closest('[data-node]');
        const model=attr?findAttrModel(attr.dataset.attrId):node&&getNode(node.dataset.ntype,node.dataset.node);
        const title=attr?attr.querySelector('.er-attr-name'):node?.querySelector('[data-edit-name]');
        if(model&&title)inlineRename(title,model.name,v=>model.name=v);`,
      pointerDown:`if(drag||attrDrag||pan)return;
        const start=nkPointer.down(e,{menuEl,edgeMenuEl,canvasEl,state,hideNodeMenu,hideEdgeMenu,resolveLink,cancelLink,
          toast:(...args)=>ui.toast(...args),t:WS.t,findAttrModel,getNode,attrHalfSize,ownerCentre,live});
        if(start)({drag=null,attrDrag=null,pan=null}=start);`,
      pointerUp:`if(!nkPointer.owns(e,drag||attrDrag||pan))return;
        const d=drag,a=attrDrag,p=pan;
        drag=attrDrag=pan=null;
        nkPointer.up(e,d,a,p,{menuEl,canvasEl,state,hideNodeMenu,hideEdgeMenu,getNode,findAttrModel,live,
          select,showNodeMenu,save:()=>{dirty=true;pushNow()},drawEdges,renderNodes,applyView,
          outputs:()=>{renderOutline();${exam?"":"rebuildOutputs();renderChecks();renderSchema()"}}});`,
      pointerMove:`if(!nkPointer.owns(e,drag||attrDrag||pan))return;
        if(nkInteraction.move(e,state.view,drag,attrDrag,pan,markup,drawnAttrs,applyView)&&!pendingFrame){
        pendingFrame=true;
        requestAnimationFrame(()=>{pendingFrame=false;drawEdges()});
      }`,
      inlineRename:'nkInteraction.rename(span,old,apply,markup,live,()=>{dirty=true;pushNow();refresh()});',
      angDiff:null,pickOpenSectorAngles:"return nkGeometry.angles(n,blocked)",edgePoint:"return nkGeometry.edgePoint(from,to,shape)",
      fkInspHTML:null, b:null, attrTagList:null, attrListHTML:null, attrDetailHTML:null, inspEmpty:null,
      renderInspector:`
        const host=$('#erTabInsp');
        if(!state.selected){
          panels.overview(host,state.model,${exam?'null':'isFull?ERSCHEMA.checks(state.model).length:null'});
          host.scrollTop=0;
          return;
        }
        const top=host.scrollTop;
        panels.clearOverview(host);
        nkInspector.er(host,state.model,state.selected,state.selectedAttr,state.linking,TYPES,{
          fkEntries,fkLabel,fkIsIdentifying,fkCandidates${exam?'':',cardHint'}
        });
        if(!state.selectedAttr)host.scrollTop=top;`
    },
    noer:{
      command:commands.noer,
      exportJSON:"nkExport.json(DDB.io,util.ident(state.model.name)+'.noer',state.model);ui.toast('已导出模型 JSON','ok')",
      selectOptions:null,bind:null,fieldRowHTML:null,
      renderInspector:`nkInspector.noer($('#noerTabInsp'),state.model.collections,state.sel,state.refMode,TYPES,ITEM_TYPES,hasChildren,state.sel?allRefs():[],WS.t);`
    },
    ra:{
      command:commands.ra,
      exportJSON:"nkExport.json(DDB.io,slug(state.model.name||'relational-algebra')+'.ra',state.model)",
      ...(exam?{}:{exportExpr:"DDB.io.download(slug(state.model.name||'relational-algebra')+'.txt',exprOf(state.model.root)+'\\n','text/plain');ui.toast('已下载表达式文本','ok')"}),
      fieldRow:null,
      renderInspector:`const host=$('#raTabInsp');
        if(!host)return;
        const selected=state.sel && findNode(state.model.root,state.sel);
        nkInspector.ra(host,selected?.node,KINDS${exam?'':', selected?undefined:exprOf(state.model.root),selected?schemaNames(selected.node):undefined'});`
    },
    translater:{
      safeFileBase:'return nkSchemaExport.safeFileBase(name)',
      sqlName:'return nkSchemaExport.sqlName(name)',
      fkGroupKey:'return nkSchemaExport.fkGroupKey(a)',
      groupAttrsByFk:'return nkSchemaExport.groupAttrsByFk(attrs)',
      collectTableFkRefs:'return nkSchemaExport.collectTableFkRefs(t)',
      tableNotationParts:'return nkSchemaExport.tableNotationParts(t)',
      textOf:'return nkSchemaExport.textOf(tables,modelName)',
      markdownOf:'return nkSchemaExport.markdownOf(tables,modelName)',
      ...(exam?{}:{ddlType:null,ddlOf:'return nkSchemaExport.ddlOf(tables,modelName)'}),
      openMenu:'menuFor={t,a};nkMenus.chip(menuEl,t,a,anchor,ui,CHIP_POP,WS.t)',
      hideMenu:'menuFor=null;nkMenus.hide(menuEl,!immediate,ui,CHIP_POP)',
      tableById:'return state.tables.find(t=>t.id===id)||null',
      names:'return nkTables.names(state.model)',
      match:'return nkTables.match(state.model,name)',
      orderAttrs:'nkTables.order(t)',
      addAttrs:'nkTables.add(t,raw,uid);state.checked=false',
      renderSrc:`nameEl.textContent=state.model?.name||'—';
        nkInspector.source(srcEl,state.model,WS.t);`
    }
  }
  for(const [file,views] of Object.entries(updates)){
    const path=out+'/assets/js/'+file+'.js'
    let source=readFileSync(path,'utf8')
    if(file==='er'){
      source=source.replace('let selectedElement,selectedAttribute;','').replace(/let (menu|edge)CloseTimer = 0;/g,'')
      source=source.replace('board=window.boardTools({','board=window.boardTools({occupied:()=>!!(drag||attrDrag||pan),')
        .replace('nodeSheet?.destroy();','board?.destroy();nodeSheet?.destroy();')
      source=source.replace('function onClick(e) {',`function onClick(e) {
        if(!state.linking&&canvasEl.contains(e.target)){
          const special=nkHits.special(canvasEl,e);
          if(special){if(special.classList.contains('isa-label'))special.click();else toggleCpkPop(special);return}
        }`)
      const a=source.indexOf('state.model.isas.forEach(function (isa)',source.indexOf("drawKeyChains(rel, 'relationship'"))
      const b=source.indexOf('patchDrawing(edgesEl,batch,cursor)',a)
      if(a<0||b<0)throw Error('Missing ISA renderer')
      source=source.slice(0,a)+'nkIsa.draw(state.model.isas,geo,state.selected,batch,labels,svgLine);\n'+source.slice(b)
    }
    if(file==='translater'){
      const menuStart=source.indexOf("menuEl.addEventListener('click', function (e)")
      const menuEnd=source.indexOf("root.addEventListener('click', function (e)",menuStart)
      if(menuStart<0||menuEnd<0)throw Error('Missing attribute menu actions')
      source=source.slice(0,menuStart)+`menuEl.addEventListener('click',e=>nkChipAction(
        e.target.closest('[data-chip-act]')?.dataset.chipAct,menuFor,
        {tableById,hideMenu,ui,orderAttrs,state,renderTables,renderOut,clear}));\n`+source.slice(menuEnd)
      const a=source.lastIndexOf("root.addEventListener('click', function (e)",source.indexOf("var act = btn.getAttribute('data-tr')"))
      const b=source.indexOf('function consumeHandoff',a)
      if(a<0||b<0)throw Error('Missing table commands')
      source=source.slice(0,a)+`root.addEventListener('click',e=>nkCommands.translater(e.target,{
        state,ui,io:DDB.io,active:DDB.room.active,t:WS.t,tablesEl,safeFileBase,clear,renderTables,renderOut,openSaved,importJson,textOf,markdownOf,addTable
        ${exam?'':',isSqlUnlocked,translateAll,renderDone,validate,loadModel,sampleModel,ddlOf'}
      }));\n`+source.slice(b)
    }
    if(file==='er')for(const method of ['addEventListener','removeEventListener']){
      const hook="window."+method+"('pointercancel', pointerUp);"
      if(!source.includes(hook))throw Error('Missing pointer lifecycle '+method)
      source=source.replace(hook,hook+"window."+method+"('blur', pointerUp);")
    }
    if(file==='ra'||file==='noer'){
      const tree=file==='ra',drag=tree?'nodeDrag':'drag'
      const begin=source.indexOf("canvasEl.addEventListener('pointerdown', function (e)")
      const stop=source.indexOf("window.addEventListener('pointermove', onPointerMove);",begin)
      const cleanup="window.removeEventListener('pointercancel', onPointerUp);"
      if(begin<0||stop<0||!source.includes(cleanup))throw Error('Missing card gesture lifecycle '+file)
      const lifecycle=`
        function contextForGesture(){
          return {root,canvasEl,state,applyView,room:DDB.room,renderEdges,pushNow,
            busy:()=>ui.toast(WS.t('In use','In uso','其他成员正在拖动')),
            ${tree?'subtreeOf,finish:id=>{state.sel=id;pushNow();refresh();scrollSelectedIntoView()}':'getCol,renderNodes'}};
        }
        canvasEl.addEventListener('pointerdown',e=>{
          if(${drag}||pan)return;
          const start=nkCardPointer.start(e,contextForGesture());
          if(start){${drag}=start.card||null;pan=start.pan||null}
        });
        function onPointerMove(e){
          if(${drag}||pan)nkCardPointer.move(e,${drag},pan,contextForGesture())
        }
        function onPointerUp(e){
          if(!nkPointer.owns(e,${drag}||pan))return;
          const d=${drag},p=pan;
          ${drag}=pan=null;
          nkCardPointer.end(e,d,p,contextForGesture())
        }
        window.addEventListener('blur',onPointerUp);
      `
      source=(source.slice(0,begin)+lifecycle+source.slice(stop)).replace(cleanup,cleanup+"window.removeEventListener('blur',onPointerUp);")
    }
    const edits=[],icons=new Map()
    const missing=new Set(Object.keys(views))
    function walk(node){
      if(!node?.type)return
      if(node.type==='VariableDeclarator'&&node.id.name==='ER_ICONS'){
        for(const entry of node.init.properties)icons.set(entry.key.name,template(entry.value,icons))
      }
      if(node.type==='AssignmentExpression'&&node.left.object?.name==='root'&&node.left.property.name==='innerHTML'&&node.right.callee?.property.name==='join'){
        const expr=node.right
        const html=expr.callee.object.elements.map(item=>template(item,icons)).join(expr.arguments[0].value)
        const key='virtual:layout-'+file
        const output=compile(html,{mode:'module',prefixIdentifiers:true,hoistStatic:true})
        modules.set(key,output.code)
        edits.push([node.start,node.end,"nkLayout(root,'"+file+"',"+(file==='er'?'isFull':'true')+")"])
        return
      }
      if(node.type==='FunctionDeclaration'&&Object.hasOwn(views,node.id.name)){
        if(!missing.delete(node.id.name))throw Error('Ambiguous renderer '+node.id.name)
        const body=views[node.id.name]
        edits.push(body===null?[node.start,node.end,'']:[node.body.start+1,node.body.end-1,body])
        return
      }
      for(const value of Object.values(node))Array.isArray(value)?value.forEach(walk):walk(value)
    }
    walk(parse(source,{ecmaVersion:'latest'}))
    if(missing.size)throw Error('Missing renderers in '+file+' '+[...missing])
    for(const [a,b,value] of edits.reverse())source=source.slice(0,a)+value+source.slice(b)
    parse(source,{ecmaVersion:'latest'})
    if(!modules.has('virtual:layout-'+file))throw Error('Missing layout for '+file)
    writeFileSync(path,source)
  }
  const boardPath=out+'/assets/js/board.js'
  let board=readFileSync(boardPath,'utf8').replaceAll('\r\n','\n')
  function boardSection(start,end,body){
    const from=board.indexOf(start),to=board.indexOf(end,from)
    if(from<0||to<0)throw Error('Missing board section '+start)
    board=board.slice(0,from)+body+'\n'+board.slice(to)
  }
  board=board.replace('window.boardTools = function ({','window.boardTools = function ({occupied,')
  boardSection('    dragBox,','    follow = null,','')
  boardSection('  const point = (e)', '  const list =', '  const point=e=>nkBoard.point(canvas,state.view,e);')
  boardSection('  function stop(e)', '  function cursor(id, p)', `
    const gestures=nkBoard.bind({root,canvas,world,state,ids,live,locked,select,findAttr,selected,list,
      paint,refresh,applyView,fitView,edges,changed,copy,paste,lock,panel,jump,occupied,
      inField:e=>DDB.util.inField(e),cancelFollow:()=>{follow=null},space:on=>{space=on},
      busy:()=>DDB.ui.toast(t('In use','In uso','其他成员正在拖动'))});
  `)
  boardSection('    yieldDrag(id) {','  };\n};','    ...gestures,')
  parse(board,{ecmaVersion:'latest'})
  writeFileSync(boardPath,board)
  const studio=out+'/assets/js/studio.js'
  let ws=readFileSync(studio,'utf8').replaceAll('\r\n','\n')
  function replaceView(start,stop,view){
    const from=ws.indexOf(start),to=ws.indexOf(stop,from)
    if(from<0||to<0)throw Error('Missing workspace view '+start)
    ws=ws.slice(0,from)+view+'\n'+ws.slice(to)
  }
  replaceView('      root.innerHTML =','      const main = root.querySelector',
    `      nkWorkspace.workspace(root,k,Object.entries(modules)${exam?'':'.filter(([key])=>!blocked(key))'}.map(([id,f])=>[id,f()]),
        current().name,t('Workspace','Spazio di lavoro','工作区'),t(...tips[k]),DEEPDB_VERSION);`)
  replaceView('    main.innerHTML =\n      row(', '    const render = () => {',
    '    nkWorkspace.projects(main,t,endpoint,dockerDAV,!!window.deepdbDesktop);')
  parse(ws,{ecmaVersion:'latest'})
  writeFileSync(studio,ws)
  const names=Object.keys(updates)
  modules.set('virtual:layouts',names.map(n=>`import {render as ${n}} from 'virtual:layout-${n}'`).join('\n')+
    `\n export default {${names.join(',')}}`)
  return {
    name:'nkdb-layouts',
    resolveId(id){if(modules.has(id))return '\0'+id},
    load(id){if(id.startsWith('\0virtual:layout'))return modules.get(id.slice(1))}
  }
}
