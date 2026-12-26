import type {Model,Entity,Isa,IsaStrategy,IsaStrategyAnalysis,Translate} from './er-types'

export function analyzeMapping(model:Model,isa:Isa,strategy:IsaStrategy,t:Translate,util:{ident:(s:string)=>string,lowerFirst:(s:string)=>string}):IsaStrategyAnalysis{
  const {ident}=util
  const entities=new Map((model.entities||[]).map(e=>[e.id,e]))
  const parent=isa.parentId?entities.get(isa.parentId):undefined
  const children=(isa.childIds||[]).map(cid=>entities.get(cid)).filter((e):e is Entity=>!!e&&e.id!==isa.parentId)
  const tot=isa.totality==='p'?'p':'t'
  const exc=isa.exclusivity==='o'?'o':'e'
  const code=tot+','+exc
  const childSet=new Set(children.map(c=>c.id))
  const parentName=parent?.name||t('(missing parent)','(padre mancante)','（缺少父实体）')
  const childNames=children.map(c=>c.name)
  const parentTable=ident(parentName)
  const childTables=children.map(c=>ident(c.name))

  function leafColNames(ent:Entity,withKey=false){
    const out:string[]=[]
    for(const a of ent.attributes||[]){
      if(a.multi||(a.derived&&!a.derived.stored))continue
      if(a.composite||a.children?.length){
        const leaves:{path:string,key?:boolean}[]=[]
        function visit(node:typeof a,path:string){
          if(node.multi||node.derived&&!node.derived.stored)return
          if(node.children?.length){
            for(const child of node.children)visit(child,path+'_'+child.name)
          }else if(!node.composite)leaves.push({path,key:node.key})
        }
        visit(a,a.name)
        const inherited=a.key&&!leaves.some(c=>c.key)
        for(const leaf of leaves)out.push(ident(leaf.path)+(withKey&&(leaf.key||inherited)?' (PK)':''))
      }else out.push(ident(a.name)+(withKey&&a.key?' (PK)':''))
    }
    return out
  }
  const parentCols=parent?leafColNames(parent,true):[]
  const childColList=children.flatMap(c=>leafColNames(c).map(col=>c.name+'.'+col))
  const parentRels=(model.relationships||[]).filter(r=>parent&&r.participants.some(p=>p.entityId===parent.id))
  const childRels=(model.relationships||[]).filter(r=>r.participants.some(p=>childSet.has(p.entityId)))

  if(!parent||!children.length){
    return {
      strategy,code,applicable:false,severity:'err',
      summary:t('Set a parent entity and at least one child entity to analyze ISA translation.','Imposta un’entità padre e almeno una figlia per analizzare la traduzione ISA.','请先设置父实体和至少一个子实体以分析 ISA 映射策略。'),
      tableDelta:0,resultingTables:[],removedTables:[],addedColumns:[],pkFkChanges:[],
      nullRisk:t('N/A','N/D','不适用'),redundancyRisk:t('N/A','N/D','不适用'),
      unpreservedConstraints:[],
      warnings:[t('Incomplete ISA: missing parent or child entities.','ISA incompleta: mancano padre o figlie.','ISA 不完整：缺少父实体或子实体。')]
    }
  }

  if(strategy==='parent-child'){
    const unpreserved:string[]=[]
    if(tot==='t')unpreserved.push(t('Totality (t): FKs alone cannot guarantee every '+parentName+' row exists in at least one child table.','Totalità (t): le sole FK non garantiscono che ogni riga di '+parentName+' compaia in almeno una figlia.','全参与 (t)：仅靠外键无法保证每条 '+parentName+' 记录至少出现在一个子表中。'))
    if(exc==='e')unpreserved.push(t('Exclusivity (e): FKs alone cannot prevent the same '+parentName+' PK from appearing in multiple child tables.','Esclusività (e): le sole FK non impediscono alla stessa PK di '+parentName+' di comparire in più figlie.','排他 (e)：仅靠外键无法阻止同一 '+parentName+' 主键同时出现在多个子表中。'))
    if(!unpreserved.length)unpreserved.push(t('None beyond referential integrity (partial + overlapping matches default FK semantics).','Nessuno oltre all’integrità referenziale (p,o corrisponde alla semantica FK standard).','除参照完整性外无未保留约束（p,o 与标准外键语义一致）。'))
    return {
      strategy,code,applicable:true,severity:'ok',
      summary:t('One table for '+parentName+' and one table per subtype ('+childNames.join(', ')+'). Works for all (t/p, e/o).','Una tabella per '+parentName+' e una per ciascun sottotipo ('+childNames.join(', ')+'). Valida per tutti i casi (t/p, e/o).','一表一类：保留父表 '+parentName+' 与各子表（'+childNames.join('、')+'），适用于所有 (t/p, e/o) 组合。'),
      tableDelta:0,
      resultingTables:[parentTable,...childTables],
      removedTables:[],
      addedColumns:childTables.map(ct=>ct+'.<PK> (PK, FK → '+parentTable+')'),
      pkFkChanges:[t('Each child table inherits '+parentName+' PK as (PK, FK → '+parentTable+').','Ogni sottotabella eredita la PK di '+parentName+' come (PK, FK → '+parentTable+').','每个子表继承 '+parentName+' 主键作为 (PK, FK → '+parentTable+')。')],
      nullRisk:t('Low — subtype attributes stay in their own tables.','Basso — gli attributi specifici restano nelle proprie tabelle.','低 — 子类属性留在各自子表中，不会产生空值稀疏。'),
      redundancyRisk:t('None — parent attributes are stored once in '+parentTable+'.','Nessuna — gli attributi del padre sono memorizzati una sola volta in '+parentTable+'.','无 — 父实体属性只在 '+parentTable+' 中存储一份。'),
      unpreservedConstraints:unpreserved,
      warnings:[]
    }
  }

  if(strategy==='single-table'){
    const disc=ident(util.lowerFirst(parentName)+'_type')
    const flags=children.map(c=>ident('is_'+util.lowerFirst(c.name)))
    const addedColumns=exc==='e'
      ?[disc+(tot==='t'?' (VARCHAR, NOT NULL)':' (VARCHAR, NULL)'),...childColList]
      :[...flags.map(f=>f+' (BOOLEAN)'),...childColList]
    const pkFkChanges=[t('Single table '+parentTable+' keeps parent PK; child tables ('+childTables.join(', ')+') are eliminated.','Una sola tabella '+parentTable+' mantiene la PK del padre; le sottotabelle ('+childTables.join(', ')+') sono eliminate.','合并为单表 '+parentTable+' 保留父表主键；消除子表（'+childTables.join('、')+'）。')]
    const warnings:string[]=[]
    if(childRels.length){
      const rNames=childRels.map(r=>r.name).join(', ')
      pkFkChanges.push(t('Relationships targeting subtypes ('+rNames+') redirect FKs to '+parentTable+' (nullable when stored on '+parentTable+').','Le relazioni sui sottotipi ('+rNames+') reindirizzano le FK su '+parentTable+' (nullable se poste su '+parentTable+').','指向子实体的关系（'+rNames+'）外键重定向到父表 '+parentTable+'（落在父表上的外键必须可空）。'))
      warnings.push(t('Subtype relationships ('+rNames+') lose subtype-level FK targeting and rely on discriminator checks.','Le relazioni dei sottotipi ('+rNames+') perdono il targeting FK specifico e dipendono dal discriminatore.','子实体关系（'+rNames+'）重定向到父表后，外键本身无法限定只引用特定子类。'))
    }
    if(childColList.length){
      warnings.push(t('NULL sparsity: '+childColList.length+' subtype attribute(s) become nullable in '+parentTable+'.','Sparsità NULL: '+childColList.length+' attributi di sottotipo diventano nullable in '+parentTable+'.','空值风险：'+childColList.length+' 个子类属性合并入 '+parentTable+' 后必须允许为 NULL。'))
    }
    const unpreserved:string[]=[]
    if(exc==='e'){
      unpreserved.push(t('CHECK constraint needed so '+disc+' matches non-NULL subtype columns'+(tot==='t'?' and stays within valid subtype values.':' (or NULL for parent-only rows).'),
        'Serve un vincolo CHECK affinché '+disc+' sia coerente con le colonne non NULL dei sottotipi'+(tot==='t'?' e nei valori ammessi.':' (o NULL per istanze solo padre).'),
        '需要 CHECK 约束确保 '+disc+' 与非空子类列匹配'+(tot==='t'?' 且取值限定在子类集合内。':'（仅父实体实例时为 NULL）。')))
    }else{
      unpreserved.push(t('CHECK constraint needed to align subtype columns with '+flags.join(', ')+(tot==='t'?' and require at least one flag TRUE (totality).':'.'),
        'Serve un vincolo CHECK per allineare le colonne dei sottotipi con '+flags.join(', ')+(tot==='t'?' e richiedere almeno un flag TRUE (totalità).':'.'),
        '需要 CHECK 约束对齐子类列与标志位 '+flags.join('、')+(tot==='t'?'，且至少一个标志为 TRUE（全参与）。':'。')))
    }
    return {
      strategy,code,applicable:true,severity:warnings.length?'warn':'ok',
      summary:t('Fold all subtypes into '+parentTable+' with '+(exc==='e'?'discriminator '+disc:'boolean flags '+flags.join(', '))+'.','Accorpa tutti i sottotipi in '+parentTable+' con '+(exc==='e'?'discriminatore '+disc:'flag booleani '+flags.join(', '))+'.','单表映射：将所有子实体合并进 '+parentTable+'，并添加'+(exc==='e'?'区分列 '+disc:'布尔标志 '+flags.join('、'))+'。'),
      tableDelta:-children.length,
      resultingTables:[parentTable],
      removedTables:childTables,
      addedColumns,
      pkFkChanges,
      nullRisk:childColList.length||childRels.length
        ?t('High — '+childColList.length+' subtype column(s) and subtype FKs in '+parentTable+' must be nullable.','Alto — '+childColList.length+' colonne dei sottotipi e relative FK in '+parentTable+' devono essere nullable.','高 — '+parentTable+' 中有 '+childColList.length+' 个子类属性及子类外键必须允许为 NULL。')
        :t('Low — subtypes have no extra attributes.','Basso — i sottotipi non hanno attributi aggiuntivi.','低 — 子实体没有额外属性。'),
      redundancyRisk:t('None — each instance is stored in one row of '+parentTable+'.','Nessuna — ogni istanza è salvata in una sola riga di '+parentTable+'.','无 — 每个实体实例只存一行记录。'),
      unpreservedConstraints:unpreserved,
      warnings
    }
  }

  // Strategy C: concrete-subtypes
  const applicable=tot==='t'&&exc==='e'
  const severity:IsaStrategyAnalysis['severity']=tot==='p'?'err':exc==='o'?'warn':'ok'
  const warnings:string[]=[]
  const unpreserved:string[]=[]
  if(tot==='p'){
    warnings.push(t('Not applicable for partial (p): removing '+parentTable+' makes it impossible to store '+parentName+'-only instances!','Non applicabile per parziale (p): rimuovere '+parentTable+' impedisce di salvare istanze solo '+parentName+'!','不适用于部分泛化 (p)：删除父表 '+parentTable+' 后将无法存储仅属于 '+parentName+' 的实例！'))
    unpreserved.push(t('Partiality (p) violated: parent-only instances have no table.','Parzialità (p) violata: le istanze solo padre non hanno tabella.','破坏部分参与 (p)：仅父实体实例无处存储。'))
  }
  if(exc==='o'){
    warnings.push(t('High warning for overlapping (o): instances belonging to multiple subtypes duplicate '+parentName+' attributes across child tables!','Avviso critico per sovrapposta (o): le istanze in più sottotipi duplicano gli attributi di '+parentName+' tra le tabelle figlie!','重叠泛化 (o) 高风险：同时属于多个子类的实例会在各子表间重复存储 '+parentName+' 属性并引发更新异常！'))
    unpreserved.push(t('Overlapping (o) redundancy: parent attributes are duplicated across child tables with no single source of truth.','Ridondanza sovrapposta (o): gli attributi del padre sono duplicati senza una fonte unica.','重叠 (o) 导致数据冗余与跨表一致性缺失。'))
  }
  unpreserved.push(t('Global PK uniqueness across sibling tables ('+childTables.join(', ')+') cannot be enforced by per-table PK constraints alone.','L’univocità globale della PK tra ('+childTables.join(', ')+') non è garantita dalle sole PK locali.','各子表（'+childTables.join('、')+'）各自的主键无法自动保证全局主键唯一。'))
  const pkFkChanges=[t('Parent table '+parentTable+' removed; parent PK and attributes copied into each concrete table ('+childTables.join(', ')+') with no ISA FK.','Tabella padre '+parentTable+' rimossa; PK e attributi del padre copiati in ogni sottotabella ('+childTables.join(', ')+') senza FK ISA.','删除父表 '+parentTable+'，将父表主键与属性下沉复制到各具体子表（'+childTables.join('、')+'），不再生成 ISA 外键。')]
  if(parentRels.length){
    const rNames=parentRels.map(r=>r.name).join(', ')
    pkFkChanges.push(t('Relationships on '+parentName+' ('+rNames+') are redirected/duplicated across each concrete child table.','Le relazioni su '+parentName+' ('+rNames+') vengono reindirizzate/replicate su ciascuna sottotabella concreta.','父实体 '+parentName+' 的关系（'+rNames+'）需重定向或拆分为各具体子表的外键/关联表。'))
    warnings.push(t('Parent relationships ('+rNames+') require per-subtype FKs or separate junction tables.','Le relazioni del padre ('+rNames+') richiedono FK per sottotipo o tabelle associative separate.','父实体关系（'+rNames+'）需要多态外键或按子表拆分的关联表。'))
  }
  return {
    strategy,code,applicable,severity,
    summary:applicable
      ?t('Remove '+parentTable+' and push its attributes + PK down into '+childTables.join(', ')+' (ideal for total + exclusive).','Rimuovi '+parentTable+' e copia attributi + PK in '+childTables.join(', ')+' (ideale per totale + esclusiva).','下沉到具体子表：移除 '+parentTable+'，将父属性与主键下沉到 '+childTables.join('、')+'（适用于全参与且排他 t,e）。')
      :t('Unsafe for ('+code+'): review warnings before removing '+parentTable+'.','Non sicura per ('+code+'): controlla gli avvisi prima di rimuovere '+parentTable+'.','对 ('+code+') 存在语义风险：移除 '+parentTable+' 前请仔细核对警告。'),
    tableDelta:-1,
    resultingTables:childTables,
    removedTables:[parentTable],
    addedColumns:parentCols.length?parentCols.map(col=>col+' → '+childTables.join(', ')):['id (PK) → '+childTables.join(', ')],
    pkFkChanges,
    nullRisk:t('Low — each concrete table holds only applicable attributes.','Basso — ogni tabella concreta contiene solo attributi pertinenti.','低 — 每个具体子表只存放自身和继承属性。'),
    redundancyRisk:exc==='o'
      ?t('High — overlapping instances duplicate all '+parentName+' attributes across multiple tables.','Alta — le istanze sovrapposte duplicano tutti gli attributi di '+parentName+' in più tabelle.','高 — 重叠实例会在多张子表中重复存储全部 '+parentName+' 属性。')
      :t('Low — exclusive (e) prevents cross-table instance duplication (schema columns repeat per subtype).','Bassa — esclusiva (e) evita duplicazioni di istanze (solo la definizione colonne si ripete).','低 — 排他约束 (e) 避免同一实例跨表重复（仅列定义在各子表重复）。'),
    unpreservedConstraints:unpreserved,
    warnings
  }
}
