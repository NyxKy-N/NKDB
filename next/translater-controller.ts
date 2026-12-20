import {h,render,Fragment,type VNode} from 'vue'

declare const __EXAM__:boolean
type Translate=(en:string,it:string,zh:string)=>string
type RefPair={table:string,column:string,group?:string}
type Field={id:string,name:string,pk:boolean,fk:boolean,_fk?:RefPair|null,_uniq?:boolean,_ord?:number,_type?:string,_nn?:boolean}
type Table={id:string,name:string,attrs:Field[],_uniqueGroups?:string[][]}
type Source={name:string,entities:unknown[],relationships:unknown[]}
type Issue={lv:'err'|'warn'|'info',msg:string}
type Snapshot={tables:Table[],model:Source|null,sql?:string}
type State=Snapshot&{checked:boolean,issues:Issue[],outMode:'schema'|'sql'}
type MenuEntry={t:Table,a:Field}
type SourceName={name:string,attrs:{name:string}[]}
type Generated={name:string,uniqueGroups?:string[][],columns:{name:string,pk?:boolean,fk?:RefPair|boolean,uniq?:boolean,type?:string,nn?:boolean}[]}
type TextExport=(tables:Table[],name?:string)=>string
type UI={
  prompt:(p:{title:string,label:string,value:string})=>Promise<string|null>
  confirm:(p:{title:string,message:string,okLabel:string,danger:boolean})=>Promise<boolean>
  toast:(message:string,status:string)=>void
  modal:(p:{title:string,wide:boolean,body:string,actions:{label:string,onClick:(close:()=>void)=>void}[]})=>HTMLElement
  switchPanel?:(panels:HTMLElement[],active:HTMLElement)=>void
}
type ToolServices={
  state:State,ui:UI,io:typeof DDB.io,active:boolean,t:Translate,tablesEl:HTMLElement,
  safeFileBase:(name:string)=>string,clear:()=>void,renderTables:()=>void,renderOut:(animate?:boolean)=>void,
  openSaved:()=>void,importJson:()=>Promise<void>,textOf:TextExport,markdownOf:TextExport,addTable:(name?:string)=>Table,
  isSqlUnlocked?:()=>boolean,translateAll?:()=>void,renderDone?:()=>void,validate?:()=>Issue[],
  loadModel?:(model:unknown)=>void,sampleModel?:()=>Source,ddlOf?:TextExport
}
declare const DDB:{
  registerTool:(kind:string,c:{title:string,mount:(root:HTMLElement)=>void})=>void
  ui:UI,util:{uid:(kind:string)=>string,esc:(value:string)=>string,fmtAgo:(at:number)=>string}
  sqlUnlocked?:()=>boolean
  store:{list:(kind:string)=>{name:string,savedAt:number}[],load:(kind:string,name:string)=>{model:unknown}|null}
  io:{pickFile:(accept:string)=>Promise<{name:string,text:string}|null>}
  draft:{load:(kind:string)=>Snapshot|null,save:(kind:string,obj:Snapshot,initial?:boolean)=>void}
  room:{guest:boolean,active:boolean,change:(kind:string)=>void,attach:(kind:string,adapter:{
    root:HTMLElement,read:()=>Pick<Snapshot,'tables'>,snapshot:()=>Snapshot,write:(data:Pick<Snapshot,'tables'>)=>void,
    source:(model:unknown)=>void,restore:(data:Snapshot)=>void,busy:()=>boolean
  })=>void}
}
declare const WS:{t:Translate}
declare const nkModels:{source:(data:unknown)=>Source|null}
declare const nkLayout:(root:HTMLElement,kind:string,standard:boolean)=>void
declare const nkInspector:{source:(el:HTMLElement,m:Source|null,t:Translate)=>void}
declare const nkNodes:{tables:(el:HTMLElement,tables:Table[],match:(name:string)=>SourceName|null,t:Translate)=>void}
declare const nkTools:{validation:(el:HTMLElement,state:Issue[]|null,t:Translate)=>void}
declare const nkCommands:{translater:(target:Element,c:ToolServices)=>void}
declare const nkMenus:{chip:(el:HTMLElement,t:Table,a:Field,anchor:HTMLElement,ui:UI,opts:object,tr:Translate)=>void,
  hide:(el:HTMLElement,animate:boolean,ui:UI,opts:object)=>void}
declare const nkChipAction:(act:string|undefined,entry:MenuEntry|null,c:{
  tableById:(id:string)=>Table|null,hideMenu:()=>void,ui:UI,orderAttrs:(t:Table)=>void,state:State,
  renderTables:()=>void,renderOut:()=>void,clear:()=>void
})=>void
declare const nkTables:{order:(t:Table)=>void,add:(t:Table,raw:string,uid:typeof DDB.util.uid)=>void,
  names:(model:Source|null)=>SourceName[],match:(model:Source|null,name:string)=>SourceName|null}
declare const ERSCHEMA:{build:(model:Source)=>{tables:Generated[]}}
declare const nkSchemaExport:{
  textOf:TextExport,markdownOf:TextExport,ddlOf:TextExport,safeFileBase:(s:string)=>string,sqlName:(s:string)=>string
  groupAttrsByFk:(a:Field[])=>({type:'fkGroup',attrs:Field[],table:string}|{type:'attr',attr:Field})[]
  collectTableFkRefs:(t:Table)=>{cols:string[],refs:string[],target:string}[]
}
const bridge=window as Window&{DDB_TR_HANDOFF?:unknown,DDB_ER_ADAPT?:(data:unknown)=>unknown}

function schemaView(tables:Table[]){
  const tag=(text:string)=>h('span',{class:'tr-rel-tag'},text)
  const comma=(nodes:VNode[])=>nodes.flatMap((v,i)=>i?[h('span',{class:'tr-rel-sep'},', '),v]:[v])
  const field=(a:Field,single=false,grouped=false)=>h('span',{
    class:['tr-rel-attr',{'tr-rel-pk':a.pk,'tr-rel-fk':a.fk}],
    title:a._fk?.table?'FK → '+nkSchemaExport.sqlName(a._fk.table)+'.'+a._fk.column:undefined
  },[a.name,single?tag('(PK)'):null,a.fk&&!grouped?tag('(FK)'):null,a._uniq?tag('(UQ)'):null])
  const group=(kind:'pk'|'fk',nodes:VNode[],title?:string)=>h('span',{class:'tr-rel-'+kind+'-grp',title},
    ['(',h('span',{class:'tr-rel-grp-in'},comma(nodes)),')',tag('('+kind.toUpperCase()+')')])
  const grouped=(attrs:Field[])=>nkSchemaExport.groupAttrsByFk(attrs).map(item=>item.type==='fkGroup'
    ?group('fk',item.attrs.map(a=>field(a,false,true)),item.table?'FK → '+item.table+' ('+item.attrs.map(a=>a._fk?.column||a.name).join(', ')+')':undefined)
    :field(item.attr))
  const fk:VNode[]=[],uq:VNode[]=[]
  const rows=tables.filter(t=>t.name||t.attrs.length).map(t=>{
    const pk=t.attrs.filter(a=>a.pk),parts=grouped(t.attrs.filter(a=>!a.pk))
    if(pk.length)parts.unshift(pk.length===1?field(pk[0],true):group('pk',grouped(pk)))
    const name=t.name||'?'
    for(const f of nkSchemaExport.collectTableFkRefs(t)){
      const ref=(cols:string[])=>cols.length>1?' ('+cols.join(', ')+')':'.'+cols[0]
      fk.push(h('div',[h('code',name+ref(f.cols)),' → ',h('code',f.target+ref(f.refs))]))
    }
    for(const fields of [t.attrs.filter(a=>a._uniq).map(a=>a.name),...t._uniqueGroups||[]]){
      if(fields?.length)uq.push(h('div',[h('code',name+' ('+fields.join(', ')+')')]))
    }
    return h('div',{class:'tr-rel-line',key:t.id},[h('span',{class:'tr-rel-name'},name),' ',
      h('span',{class:'tr-rel-p'},'('),...comma(parts),h('span',{class:'tr-rel-p'},')')])
  })
  if(!rows.length)return h('div',{class:'tr-out-empty'},WS.t('(empty)','(vuoto)','（空）'))
  const meta=(label:string,children:VNode[])=>h('div',{class:'tr-out-meta'},[h('b',label),...children])
  if(fk.length)rows.push(meta(WS.t('Foreign keys','Chiavi esterne','外键'),fk))
  if(uq.length)rows.push(meta(WS.t('Unique','Univoco','唯一约束'),uq))
  return h(Fragment,rows)
}
  function sampleModel() {
    function at(id:string,name:string,key=false) { return { id: id, name: name, type: 'VARCHAR(64)', key: !!key }; }
    return {
      version: 1, name: 'Vendita',
      entities: [
        { id: 'e1', type: 'entity', name: 'PuntoVendita', x: 100, y: 100, attributes: [at('a1', 'ID', true), at('a2', 'nomeResponsabile'), at('a3', 'Indirizzo'), at('a4', 'Telefono')] },
        { id: 'e2', type: 'entity', name: 'Cucina', x: 400, y: 100, attributes: [at('a5', 'Nome', true), at('a6', 'Materiale'), at('a7', 'Prezzo'), at('a8', 'tipoStile'), at('a9', 'nomeDesigner'), at('a10', 'Epoca')] },
        { id: 'e3', type: 'entity', name: 'Cliente', x: 700, y: 100, attributes: [at('a11', 'CF', true), at('a12', 'Indirizzo'), at('a13', 'Nome'), at('a14', 'Cognome')] }
      ],
      relationships: [{
        id: 'r1', type: 'relationship', name: 'Ordinare', x: 400, y: 400, attributes: [at('a15', 'modPagamento'), at('a16', 'Data')],
        participants: [
          { id: 'p1', entityId: 'e1', min: 0, max: 'N', role: '' },
          { id: 'p2', entityId: 'e3', min: 0, max: 'N', role: '' },
          { id: 'p3', entityId: 'e2', min: 0, max: 'N', role: '' }
        ]
      }],
      isas: []
    };
  }


function mount(root:HTMLElement){
    const {util,ui,store}=DDB,{uid,esc}=util
    const KIND='er',norm=nkModels.source
    const {textOf,markdownOf,safeFileBase}=nkSchemaExport
    const state:State={model:null,tables:[],issues:[],checked:false,outMode:'schema'}
    nkLayout(root,'translater',true)
    const $=(s:string)=>root.querySelector<HTMLElement>(s)!
    var srcEl = $('#trSrc'), tablesEl = $('#trTables'), doneEl = $('#trDone'), outSchemaEl = $('#trOutSchema'), outSqlEl = $('#trOutSql'), nameEl = $('#trModelName'), menuEl = $('#trMenu');
    var CHIP_POP = { scale: 0.92, shift: 0.28, open: 200, close: 145 };

    function tableById(id:string|null) {return state.tables.find(t=>t.id===id)||null}
    function names() {return nkTables.names(state.model)}
    function match(name:string) {return nkTables.match(state.model,name)}

    function renderSrc() {nameEl.textContent=state.model?.name||'—';
        nkInspector.source(srcEl,state.model,WS.t);}

    function addTable(name="") { const t:Table = { id: uid('t'), name: name || '', attrs: [] }; state.tables.push(t); state.checked = false; return t; }
    function addAttrs(t:Table,raw:string) {nkTables.add(t,raw,uid);state.checked=false}
    function orderAttrs(t:Table) {nkTables.order(t)}


    let frame=0
    function renderTables(){
      nkNodes.tables(tablesEl,state.tables,match,WS.t)
      cancelAnimationFrame(frame)
      frame=requestAnimationFrame(pkLines)
    }
    const inputTable=(el:HTMLInputElement)=>tableById(el.dataset.tableName??el.dataset.attrInput??null)
    function append(inp:HTMLInputElement){
      const t=inputTable(inp)
      if(!t||!inp.value.trim())return
      addAttrs(t,inp.value)
      inp.value=''
      renderTables();renderOut();clear()
    }
    tablesEl.addEventListener('input',({target})=>{
      if(!(target instanceof HTMLInputElement)||!target.hasAttribute('data-table-name'))return
      const t=inputTable(target)
      if(t){t.name=target.value;clear();DDB.room.change('translater')}
    })
    tablesEl.addEventListener('change',({target})=>{
      if(target instanceof HTMLInputElement&&target.hasAttribute('data-table-name'))commit(inputTable(target),target)
    })
    tablesEl.addEventListener('focusout',({target})=>{
      if(target instanceof HTMLInputElement&&target.hasAttribute('data-attr-input'))append(target)
    })
    tablesEl.addEventListener('keydown',e=>{
      const inp=e.target
      if(!(inp instanceof HTMLInputElement)||e.isComposing)return
      const t=inputTable(inp)
      if(!t)return
      if(inp.hasAttribute('data-table-name')&&e.key==='Enter'){
        e.preventDefault();commit(t,inp)
      }else if(inp.hasAttribute('data-attr-input')&&(e.key===','||e.key==='Enter')){
        e.preventDefault();append(inp)
      }else return
      tablesEl.querySelector<HTMLInputElement>('[data-attr-input="'+CSS.escape(t.id)+'"]')?.focus()
    })
    function entry(el:HTMLElement){
      const t=tableById(el.dataset.table??null)
      const a=t?.attrs.find(x=>x.id===el.dataset.chip)
      return t&&a?{t,a}:null
    }
    tablesEl.addEventListener('dblclick',async e=>{
      const chip=e.target instanceof Element&&e.target.closest<HTMLElement>('[data-chip]')
      if(!chip)return
      const current=entry(chip)
      if(!current)return
      e.preventDefault();e.stopPropagation();hideMenu()
      const name=(await ui.prompt({title:WS.t('Rename attribute','Rinomina attributo','重命名属性'),label:WS.t('Name','Nome','名称'),value:current.a.name}))?.trim()
      if(!name||entry(chip)?.a!==current.a)return
      current.a.name=name
      renderTables();renderOut();clear()
    })
    tablesEl.addEventListener('click',async e=>{
      if(!(e.target instanceof Element))return
      const chip=e.target.closest<HTMLElement>('[data-chip]')
      if(chip){
        e.stopPropagation()
        const current=entry(chip)
        if(!current)return
        if(menuFor?.a===current.a&&!menuEl.hidden)hideMenu()
        else openMenu(current.t,current.a,chip)
        return
      }
      const del=e.target.closest<HTMLElement>('[data-del-table]')
      const tb=del&&tableById(del.dataset.delTable??null)
      if(!tb)return
      const ok=await ui.confirm({title:WS.t('Delete table','Elimina tabella','删除表'),
        message:WS.t('Delete table "'+tb.name+'" and its attributes?','Eliminare la tabella "'+tb.name+'" e i suoi attributi?','删除表“'+tb.name+'”及其属性？'),
        okLabel:WS.t('Delete','Elimina','删除'),danger:true})
      if(!ok||tableById(tb.id)!==tb)return
      state.tables=state.tables.filter(t=>t!==tb)
      renderTables();renderOut();clear()
    })
    function commit(t:Table|null, inp:HTMLInputElement) {
      if (!t) return;
      var raw = String(t.name || '').trim(); if (!raw) return;
      var m = match(raw);
      t.name = (m ? m.name : raw).toUpperCase();
      inp.value = t.name;
      renderTables(); renderOut(); clear();
    }

    function pkLines() {
      tablesEl.querySelectorAll('.tr-chips').forEach(function (box) {
        var line = box.querySelector<HTMLElement>('.tr-pk-line'); if (!line) return;
        var chipsEl = box.querySelectorAll('.tr-chip.pk');
        box.classList.remove('is-pk-wrapped');
        if (!chipsEl.length) { line.style.display = 'none'; return; }
        var b = box.getBoundingClientRect(), f = chipsEl[0].getBoundingClientRect(), l = chipsEl[chipsEl.length - 1].getBoundingClientRect();
        if (Math.abs(l.top - f.top) > 6) {
          line.style.display = 'none';
          box.classList.add('is-pk-wrapped');
          return;
        }
        line.style.display = 'block';
        line.style.left = (f.left - b.left) + 'px';
        line.style.width = Math.max(10, l.right - f.left) + 'px';
        line.style.top = (f.bottom - b.top + 3) + 'px';
      });
    }

    let menuFor:MenuEntry|null=null;
    function openMenu(t:Table,a:Field,anchor:HTMLElement) {menuFor={t,a};nkMenus.chip(menuEl,t,a,anchor,ui,CHIP_POP,WS.t)}
    function hideMenu(immediate=false) {menuFor=null;nkMenus.hide(menuEl,!immediate,ui,CHIP_POP)}
    menuEl.addEventListener('click',e=>nkChipAction(
        (e.target as Element).closest<HTMLElement>('[data-chip-act]')?.dataset.chipAct,menuFor,
        {tableById,hideMenu,ui,orderAttrs,state,renderTables,renderOut,clear}));
root.addEventListener('click', function (e) {
      if (!menuEl.hidden && !(e.target as Element).closest('#trMenu') && !(e.target as Element).closest('[data-chip]')) hideMenu();
    });

    function renderOut(animateSwitch=false,initial=false){
      const sample=window.nkRenderSample,start=sample?performance.now():0
      DDB.room.change('translater')
      const snapshot:Snapshot={model:state.model,tables:state.tables}
      if(!__EXAM__)snapshot.sql=DDB.sqlUnlocked?.()?nkSchemaExport.ddlOf(state.tables,state.model?.name):''
      if(!DDB.room.guest)DDB.draft.save('translater',snapshot,initial)
      render(schemaView(state.tables),outSchemaEl)
      if(!__EXAM__){
        const ddl=snapshot.sql
      outSqlEl.textContent = ddl || '-- (empty)';
      outSqlEl.classList.toggle('is-empty', !ddl);
      var targetEl = state.outMode === 'sql' ? outSqlEl : outSchemaEl;
      if (animateSwitch && ui.switchPanel) {
        ui.switchPanel([outSchemaEl, outSqlEl], targetEl);
      } else {
        outSchemaEl.classList.toggle('hidden', state.outMode !== 'schema');
        outSqlEl.classList.toggle('hidden', state.outMode !== 'sql');
      }
      root.querySelectorAll('[data-tr-out]').forEach(function (tab) {
        var on = tab.getAttribute('data-tr-out') === state.outMode;
        tab.classList.toggle('active', on);
        tab.setAttribute('aria-selected', on ? 'true' : 'false');
      });
    }

      sample?.(start)
    }
    function clear(){
      state.issues=[];state.checked=false
      if(!__EXAM__)nkTools.validation(doneEl,null,WS.t)
    }
    function loadModel(m:unknown) {
      if(DDB.room.active){
        ui.toast(WS.t('Shared source follows designER','La sorgente segue designER','协作时源模型跟随 designER'),'warn');
        return;
      }
      state.model = norm(m);
      state.tables = [];
      addTable('');
      state.checked = false;
      renderSrc(); renderTables(); renderOut(); clear();
    }

    function openSaved() {
      var list = store.list(KIND);
      if (!list.length) { ui.toast('No saved ER models yet — save one in designER first', 'warn'); return; }
      var m = ui.modal({
        title: 'Open saved ER model', wide: true,
        body: '<div class="store-list">' + list.map(function (r) {
          return '<div class="store-item"><div><div class="si-name">' + esc(r.name) + '</div><div class="si-meta">' + util.fmtAgo(r.savedAt) + '</div></div>' +
          '<div class="si-actions"><button class="btn btn--sm btn--primary" data-open="' + esc(r.name) + '">Load</button></div></div>';
        }).join('') + '</div>',
        actions: [{ label: 'Close', onClick: function (close) { close(); } }]
      });
      m.querySelectorAll('[data-open]').forEach(function (b) {
        b.addEventListener('click', function () {
          var rec = store.load(KIND, b.getAttribute('data-open')!);
          if (!rec) { ui.toast('Could not read the model', 'err'); return; }
          if(DDB.room.active)return loadModel(rec.model);
          loadModel(rec.model);
          ui.toast('Loaded: ' + b.getAttribute('data-open'), 'ok');
          var c = m.querySelector<HTMLElement>('.icon-btn'); if (c) c.click();
        });
      });
    }

    async function importJson() {
      var f = await DDB.io.pickFile('.json,.er,application/json');
      if (!f) return;
      try {
        let data:unknown = JSON.parse(f.text);
        if (bridge.DDB_ER_ADAPT) data = bridge.DDB_ER_ADAPT(data);
        var model = norm(data && typeof data==='object' && 'model' in data ? data.model : data);
        if (!model || (!model.entities.length && !model.relationships.length)) { ui.toast('This JSON does not contain an ER model', 'err'); return; }
        model.name = model.name || f.name.replace(/\.json$/i, '');
        if(DDB.room.active)return ui.toast(WS.t('Shared source follows designER','La sorgente segue designER','协作时源模型跟随 designER'),'warn');
        loadModel(model);
        ui.toast('Imported: ' + model.name, 'ok');
      } catch (e) { ui.toast('Could not parse the JSON', 'err'); }
    }



    const commands:ToolServices={state,ui,io:DDB.io,active:DDB.room.active,t:WS.t,tablesEl,safeFileBase,
      clear,renderTables,renderOut,openSaved,importJson,textOf,markdownOf,addTable}
    if(!__EXAM__){
      const isSqlUnlocked=()=>!!DDB.sqlUnlocked?.()
    function translateAll() {
      if (!state.model || !state.model.entities || !state.model.entities.length) { ui.toast('Load an ER model first', 'warn'); return; }
      var built;
      try { built = ERSCHEMA.build(state.model); } catch (e) { ui.toast('Translate failed', 'err'); return; }
      const previousTables=state.tables.filter(t=>t.name||t.attrs.length);
      const generated = (built.tables || []).map(function (t) {
        const tb:Table = { id: uid('t'), name: String(t.name || '').toUpperCase(), attrs: [], _uniqueGroups: (t.uniqueGroups || []).slice() };
        (t.columns || []).forEach(function (c) {
          tb.attrs.push({
            id: uid('a'),
            name: c.name,
            pk: !!c.pk,
            fk: !!c.fk,
            _uniq: !!c.uniq,
            _type: c.type || '',
            _nn: !!c.nn,
            _fk: (c.fk && typeof c.fk === 'object') ? { table: c.fk.table || '', column: c.fk.column || '', group: c.fk.group || '' } : null,
            _ord: tb.attrs.length
          });
        });
        orderAttrs(tb);
        return tb;
      });
      if(previousTables.length){
        const byName=new Map(previousTables.map(t=>[t.name.toLowerCase(),t]));
        const changes=generated.filter(t=>JSON.stringify(t.attrs.map(x=>x.name))!==JSON.stringify(byName.get(t.name.toLowerCase())?.attrs.map(x=>x.name))).map(x=>x.name);
        const choice=prompt(WS.t('1 Merge new fields · 2 Replace · Cancel to keep current','1 Unisci nuovi campi · 2 Sostituisci · Annulla per mantenere','1 合并新字段 · 2 全部替换 · 取消保留原模式')+'\nΔ '+changes.join(', '),'1');
        if(choice!=='1'&&choice!=='2')return;
        if(choice==='1'){
          for(const table of generated){
            const old=byName.get(table.name.toLowerCase());
            if(!old)previousTables.push(table);
            else for(const col of table.attrs)if(!old.attrs.some(a=>a.name===col.name))old.attrs.push(col);
          }
          state.tables=previousTables;
        }else state.tables=generated;
      }else state.tables=generated;
      state.checked = false;
      renderTables(); renderOut(); clear();
      ui.toast('Translated ' + state.tables.length + ' tables', 'ok');
    }


    function validate() {
      const iss:Issue[]=[], seen:Record<string,boolean> = Object.create(null), idx = names();
      state.tables.forEach(function (t, i) {
        var label = t.name || ('Table ' + (i + 1)), up = (t.name || '').toUpperCase();
        if (!t.name) iss.push({ lv: 'err', msg: 'Table ' + (i + 1) + ' has no name.' });
        else if (seen[up]) iss.push({ lv: 'err', msg: 'Table name "' + t.name + '" is duplicated.' });
        seen[up] = true;
        if (state.model && !match(t.name)) iss.push({ lv: 'warn', msg: 'Table "' + label + '" has no matching entity or relationship in the ER model (case-insensitive).' });
        if (!t.attrs.length) iss.push({ lv: 'err', msg: 'Table "' + label + '" has no attributes yet.' });
        const as:Record<string,boolean>=Object.create(null);
        t.attrs.forEach(function (a) {
          var au = (a.name || '').toUpperCase();
          if (!a.name) iss.push({ lv: 'err', msg: 'Table "' + label + '" contains an empty attribute name.' });
          else if (as[au]) iss.push({ lv: 'err', msg: 'Table "' + label + '": attribute "' + a.name + '" is duplicated.' });
          as[au] = true;
        });
        if (!t.attrs.some(function (a) { return a.pk; })) iss.push({ lv: 'warn', msg: 'Table "' + label + '" has no primary key (PK) yet.' });
        /* 与 ER 模型对比：多出的属性报错（FK 属性名例外），缺少的属性报错 */
        var m = state.model ? match(t.name) : null;
        if (m && m.attrs && m.attrs.length) {
          const modelNames:Record<string,string>=Object.create(null);
          m.attrs.forEach(function (ma) { modelNames[String(ma.name || '').toUpperCase()] = ma.name; });
          const own:Record<string,boolean>=Object.create(null);
          t.attrs.forEach(function (a) {
            var au = String(a.name || '').toUpperCase();
            own[au] = true;
            if (!modelNames[au] && !a.fk) iss.push({ lv: 'err', msg: 'Table "' + label + '": attribute "' + a.name + '" does not exist in the ER entity/relationship. (FK columns are exempt.)' });
          });
          Object.keys(modelNames).forEach(function (k) {
            if (!own[k]) iss.push({ lv: 'err', msg: 'Table "' + label + '" is missing attribute "' + modelNames[k] + '" from the ER model.' });
          });
        }
      });
      if (state.model) {
        var miss = idx.filter(function (x) { return !state.tables.some(function (t) { return t.name.toUpperCase() === x.name.toUpperCase(); }); });
        if (miss.length) iss.push({ lv: 'info', msg: 'The model has ' + miss.length + ' names not present in the schema: ' + miss.map(function (x) { return x.name; }).join(', ') + '.' });
      }
      if (!state.tables.length) iss.push({ lv: 'err', msg: 'No tables yet — press + Table or import a model.' });
      return iss;
    }


    function renderDone(){nkTools.validation(doneEl,state.checked?state.issues:null,WS.t)}
    window.addEventListener('ddb:sql-unlock', function () {
      if (!isSqlUnlocked() && state.outMode === 'sql') {
        state.outMode = 'schema';
      }
      renderOut(false);
    });

      Object.assign(commands,{isSqlUnlocked,translateAll,renderDone,validate,loadModel,sampleModel,ddlOf:nkSchemaExport.ddlOf})
    }
    root.addEventListener('click',e=>{
      if(!(e.target instanceof Element))return
      commands.active=DDB.room.active
      nkCommands.translater(e.target,commands)
    })
function consumeHandoff(model:unknown) {
      if (!model) return;
      bridge.DDB_TR_HANDOFF = null;
      if(DDB.room.active)return;
      loadModel(model);
      ui.toast('Loaded model from designER', 'ok');
    }

    const previous=DDB.draft.load('translater');
    if(previous && Array.isArray(previous.tables)){
      state.tables=previous.tables;
      state.model=previous.model;
    }else addTable('');
    renderTables(); renderSrc(); renderOut(false, true);
    DDB.room.attach('translater',{
      root,
      read:()=>structuredClone({tables:state.tables}),
      snapshot:()=>structuredClone({tables:state.tables,model:state.model}),
      write(value){state.tables=value?.tables||[];clear();renderTables();renderOut()},
      source(m){state.model=norm(m);renderSrc();clear()},
      restore(saved){state.model=saved.model;state.tables=saved.tables;clear();renderSrc();renderTables();renderOut()},
      busy:()=>root.isConnected && root.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement && document.activeElement.matches('[data-attr-input]') && !!document.activeElement.value
    });
    if (bridge.DDB_TR_HANDOFF) consumeHandoff(bridge.DDB_TR_HANDOFF);
    window.addEventListener('ddb:translater-load', function (ev) {
      var m = (ev instanceof CustomEvent&&ev.detail?.model) || bridge.DDB_TR_HANDOFF;
      if (m) consumeHandoff(m);
    });
  }

DDB.registerTool('translater',{title:'translatER · ER → schema',mount})
