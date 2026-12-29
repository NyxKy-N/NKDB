import {reactElement,classNames,mount as mountRoot,Fragment,type UIElement} from './react-ui'
type Translate=(en:string,it:string,zh:string)=>string
type Issue={level:string,msg:string,target?:unknown}

export function validation(host:HTMLElement,items:Issue[],t:Translate,wrap=false){
  const success=items.length===0||items.length===1&&items[0].level==='ok'
  const view=success?reactElement('div',{className:'check-ok'},'✓ '+(items[0]?.msg||
    t('The model looks good','Il modello sembra corretto','模型看起来没有问题'))):
    reactElement('div',{className:'check-list'},items.map((c,i)=>
      reactElement('div',{className:classNames(['check-item',c.level])},[
        reactElement('span',{className:'cdot'}),reactElement('span',{className:'cmsg','data-i18n-skip':''},c.msg),
        c.target?reactElement('button',{className:'cgo',type:'button','data-act':'locate-check','data-idx':i},
          t('Locate','Individua','定位')):null])))
  // Keep the command's lookup table in precisely the same order as the list.
  mountRoot(wrap?reactElement('div',{className:'insp'},[view]):view,host)
}

export function referenceLabels(host:HTMLElement,labels:{x:number,y:number,text:string}[]){
  mountRoot(reactElement(Fragment,null,labels.map(l=>reactElement('span',{className:'er-edge-label',
    style:{left:l.x+'px',top:l.y+'px'}},[reactElement('span',{className:'card'},l.text)]))),host)
}

export function expression(host:HTMLElement,text:string,names:string[]|null|undefined,t:Translate,
  extra:{columns:(name:string,index:number)=>UIElement,lineage?:UIElement,rewrites:UIElement,actions:UIElement[]}){
  const section=(title:string,body:UIElement)=>reactElement('div',{className:'insp-section'},[
    reactElement('div',{className:'insp-title'},title),body])
  const action=(act:string,label:string,cls='btn btn--sm')=>reactElement('button',{className:cls,type:'button','data-act':act},label)
  mountRoot(reactElement('div',{className:'insp'},[
    section(t('Relational algebra','Algebra relazionale','关系代数表达式'),
      reactElement('div',{className:'code-wrap'},[action('copy-expr',t('Copy','Copia','复制'),'code-copy'),
        reactElement('pre',{className:'code ra-expr'},text)])),
    section(t('Output columns','Colonne in uscita','输出字段'),names?
      reactElement('div',{className:'ra-cols',style:{padding:0}},names.map(extra.columns)):
      reactElement('div',{className:'hint'},t('Incomplete expression','Espressione incompleta','无法推断（表达式不完整）。'))),
    extra.lineage,
    section(t('Export','Esporta','导出'),reactElement('div',{className:'insp-actions'},[
      action('export-expr',t('Download .txt','Scarica .txt','下载 .txt')),
      action('export-json',t('Export JSON','Esporta JSON','导出 JSON')),
      action('import-json',t('Import JSON','Importa JSON','导入 JSON')),...extra.actions])),
    section(t('Operators','Operatori','运算符说明'),reactElement('div',{className:'hint'},t(
      'σ Selection · π Projection · ρ Rename · ⋈ Join / Natural join · ⟕ Left outer · ⟖ Right outer · ⟗ Full outer · ⋉ Left semi · ⋊ Right semi · ▷ Anti-join · × Product · ∪ Union · ∩ Intersection · − Difference · γ Aggregate · ÷ Division · τ Sort · δ Distinct',
      'σ Selezione · π Proiezione · ρ Rinomina · ⋈ Join / Join naturale · ⟕ Left outer · ⟖ Right outer · ⟗ Full outer · ⋉ Semi-join sinistro · ⋊ Semi-join destro · ▷ Anti-join · × Prodotto · ∪ Unione · ∩ Intersezione · − Differenza · γ Aggregazione · ÷ Divisione · τ Ordinamento · δ Distinti',
      'σ 选择 · π 投影 · ρ 重命名 · ⋈ 连接 / 自然连接 · ⟕ 左外连接 · ⟖ 右外连接 · ⟗ 全外连接 · ⋉ 左半连接 · ⋊ 右半连接 · ▷ 反连接 · × 积 · ∪ 并 · ∩ 交 · − 差 · γ 聚合 · ÷ 除 · τ 排序 · δ 去重。'))),extra.rewrites
  ]),host)
}
