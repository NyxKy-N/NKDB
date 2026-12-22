import {h,render} from 'vue'
import {checkSyncGraph,type GraphProblem} from './sync-graph'
import type {Translate} from './projects'

type Project={name:string,data:Record<string,{model?:{entities?:unknown[],relationships?:unknown[]}}>}
type Button={label:string,primary?:boolean,onClick:(close:()=>void)=>void}
declare const DDB:{ui:{modal:(opts:{title:string,onMount:(panel:HTMLElement)=>void,onDismiss:()=>void,actions:Button[]})=>void}}

// Reuse the synchronization guard without normalizing or saving any imported data.
export function reviewProjects(projects:Project[],t:Translate,importing:boolean){
  const messages:Record<GraphProblem,string>={
    structure:t('Invalid ER structure','Struttura ER non valida','ER 数据结构异常'),
    reference:t('Missing entity or field reference','Riferimento a entità o attributo mancante','实体或属性引用失效'),
    duplicate:t('Duplicate identifier','Identificatore duplicato','标识符重复'),
    cycle:t('Circular ISA hierarchy','Ciclo nella gerarchia ISA','ISA 层次中存在循环')
  }
  type Level='error'|'warning'|'ok'
  const levels={error:t('Error','Errore','错误'),warning:t('Warning','Avviso','警告'),ok:t('Passed','Superato','通过')}
  const groups:{name:string,lines:{level:Level,text:string}[]}[]=[]
  let warnings=0
  for(const {name,data} of projects){
    const lines:{level:Level,text:string}[]=[]
    const add=(level:Level,text:string)=>lines.push({level,text})
    try{
      const {fields,unassigned}=checkSyncGraph(data.er)
      if(!importing){
        const model=data.er?.model
        add(model?'ok':'warning',model?
          [model.entities!.length+' '+t('entities','entità','个实体'),model.relationships!.length+' '+t('relationships','associazioni','个关系'),fields+' '+t('fields','attributi','个属性')].join(' · '):
          t('No ER diagram in this project.','Nessun diagramma ER in questo progetto.','此项目没有 ER 图。'))
        if(model)add('ok',t('ER references checked.','Riferimenti ER verificati.','ER 引用检查通过。'))
        if(unassigned)add('warning',t('Legacy objects without IDs','Oggetti precedenti senza ID','旧格式中缺少标识符的对象')+' · '+unassigned)
      }
    }catch(error){
      const {reason,at}=error as {reason?:GraphProblem,at?:string}
      if(!reason)throw error
      warnings++
      add('error',[messages[reason],typeof at==='string'?at.slice(0,120):''].filter(Boolean).join(' · '))
    }
    if(lines.length)groups.push({name,lines})
  }
  if(importing&&!warnings)return true
  const advice=t('Keep the original file. Check the indicated objects before automatic sync.',
    'Conserva il file originale. Controlla gli elementi indicati prima della sincronizzazione automatica.',
    '请保留原文件，在自动同步前检查上述对象。')
  return new Promise<boolean>(resolve=>{
    let body:HTMLElement|null=null
    const actions:Button[]=[{label:importing?t('Cancel','Annulla','取消'):t('Close','Chiudi','关闭'),onClick:close=>close()}]
    if(importing)actions.push({label:t('Import as a copy','Importa come copia','导入为副本'),primary:true,onClick:close=>{resolve(true);close()}})
    DDB.ui.modal({
      title:t('ER compatibility','Compatibilità ER','ER 兼容性检查'),actions,
      onMount(panel){
        body=panel.querySelector<HTMLElement>('.modal-body')!
        const multi=groups.length>1
        render(h('div',{class:'nk-compatibility'},[
          ...groups.map(({name,lines})=>h(multi?'details':'section',
            multi?{open:lines.some(l=>l.level==='error')}:{},[
              h(multi?'summary':'strong',name),
              ...lines.map(({level,text})=>h('p',[h('span',{'data-level':level},levels[level]),text]))
            ])),
          warnings?h('p',advice):null
        ]),body)
      },
      onDismiss(){if(body)render(null,body);resolve(false)}
    })
  })
}
