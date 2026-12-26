import {h,render,Fragment,type VNode} from 'vue'
type Translate=(en:string,it:string,zh:string)=>string
type Issue={level:string,msg:string,target?:unknown}

export function validation(host:HTMLElement,items:Issue[],t:Translate,wrap=false){
  const success=items.length===0||items.length===1&&items[0].level==='ok'
  const view=success?h('div',{class:'check-ok'},'✓ '+(items[0]?.msg||
    t('The model looks good','Il modello sembra corretto','模型看起来没有问题'))):
    h('div',{class:'check-list'},items.map((c,i)=>
      h('div',{class:['check-item',c.level]},[
        h('span',{class:'cdot'}),h('span',{class:'cmsg'},c.msg),
        c.target?h('button',{class:'cgo',type:'button','data-act':'locate-check','data-idx':i},
          t('Locate','Individua','定位')):null])))
  // Keep the command's lookup table in precisely the same order as the list.
  render(wrap?h('div',{class:'insp'},[view]):view,host)
}

export function referenceLabels(host:HTMLElement,labels:{x:number,y:number,text:string}[]){
  render(h(Fragment,null,labels.map(l=>h('span',{class:'er-edge-label',
    style:{left:l.x+'px',top:l.y+'px'}},[h('span',{class:'card'},l.text)]))),host)
}

export function expression(host:HTMLElement,text:string,names:string[]|null|undefined,t:Translate){
  const section=(title:string,body:VNode)=>h('div',{class:'insp-section'},[
    h('div',{class:'insp-title'},title),body])
  const action=(act:string,label:string,cls='btn btn--sm')=>h('button',
    {class:cls,type:'button','data-act':act},label)
  render(h('div',{class:'insp'},[
    section(t('Relational algebra','Algebra relazionale','关系代数表达式'),
      h('div',{class:'code-wrap'},[action('copy-expr',t('Copy','Copia','复制'),'code-copy'),
        h('pre',{class:'code ra-expr'},text)])),
    section(t('Output columns','Colonne in uscita','输出字段'),names?
      h('div',{class:'ra-cols',style:{padding:0}},names.map(n=>h('span',n))):
      h('div',{class:'hint'},t('Incomplete expression','Espressione incompleta','无法推断（表达式不完整）。'))),
    section(t('Export','Esporta','导出'),h('div',{class:'insp-actions'},[
      action('export-expr',t('Download .txt','Scarica .txt','下载 .txt')),
      action('export-json',t('Export JSON','Esporta JSON','导出 JSON')),
      action('import-json',t('Import JSON','Importa JSON','导入 JSON'))])),
    section(t('Operators','Operatori','运算符说明'),h('div',{class:'hint'},t(
      'σ Selection · π Projection · ρ Rename · ⋈ Join / Natural join · ⟕ Left outer · ⟖ Right outer · ⟗ Full outer · ⋉ Left semi · ⋊ Right semi · ▷ Anti-join · × Product · ∪ Union · ∩ Intersection · − Difference · γ Aggregate · ÷ Division · τ Sort · δ Distinct',
      'σ Selezione · π Proiezione · ρ Rinomina · ⋈ Join / Join naturale · ⟕ Left outer · ⟖ Right outer · ⟗ Full outer · ⋉ Semi-join sinistro · ⋊ Semi-join destro · ▷ Anti-join · × Prodotto · ∪ Unione · ∩ Intersezione · − Differenza · γ Aggregazione · ÷ Divisione · τ Ordinamento · δ Distinti',
      'σ 选择 · π 投影 · ρ 重命名 · ⋈ 连接 / 自然连接 · ⟕ 左外连接 · ⟖ 右外连接 · ⟗ 全外连接 · ⋉ 左半连接 · ⋊ 右半连接 · ▷ 反连接 · × 积 · ∪ 并 · ∩ 交 · − 差 · γ 聚合 · ÷ 除 · τ 排序 · δ 去重。')))
  ]),host)
}
