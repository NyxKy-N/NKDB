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
  const updates={
    er:{
      normalizeSelection:'nkRecords.normalize(state,getNode)',
      deleteSelected:'nkRecords.remove(state,getNode,delNode,delAttribute,delChild)',
      allNodes:'return nkRecords.all(state.model)',
      findAttrModel:'return nkRecords.find(state.model,id)||null',
      paintSelection:'nkInteraction.paint(state,nodeById,attrElements,overlayEl);',
      select:'nkInteraction.select(state,ntype,id,attrId);paintSelection();renderOutline();renderInspector();updateToolbar();',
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
      selectOptions:null,bind:null,fieldRowHTML:null,
      renderInspector:`nkInspector.noer($('#noerTabInsp'),state.model.collections,state.sel,state.refMode,TYPES,ITEM_TYPES,hasChildren,state.sel?allRefs():[],WS.t);`
    },
    ra:{
      fieldRow:null,
      renderInspector:`const host=$('#raTabInsp');
        if(!host)return;
        const selected=state.sel && findNode(state.model.root,state.sel);
        nkInspector.ra(host,selected?.node,KINDS${exam?'':', selected?undefined:exprOf(state.model.root),selected?schemaNames(selected.node):undefined'});`
    },
    translater:{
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
    if(file==='er')source=source.replace('let selectedElement,selectedAttribute;','')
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
