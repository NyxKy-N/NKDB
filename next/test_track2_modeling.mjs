import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {fileURLToPath} from 'node:url'

process.chdir(fileURLToPath(new URL('.',import.meta.url)))

const bundle=await build({
  stdin:{
    contents:[
      "export * from './subdiagrams.ts'",
      "export * from './schema-linter.ts'",
      "export * from './batch-refactor.ts'",
      "export * from './domains.ts'",
      "export * from './design-index.ts'",
      "export {review} from './model-review.ts'"
    ].join('\n'),
    resolveDir:process.cwd()
  },
  bundle:true,
  format:'esm',
  // The review entry registers UI listeners and measures labels. Exercise its no-canvas fallback.
  banner:{js:`
    const document = new EventTarget(), window = new EventTarget()
    document.createElement = tag => {
      if (tag !== "canvas") throw new Error("Unexpected DOM access: " + tag)
      return { getContext: () => null }
    }
  `},
  external:['./react-ui'],
  write:false
})

// Provide a minimal React UI stub for modules that import UI helpers only for UI rendering.
const uiStub=`export const reactElement=(...a)=>({v:a});export const nativeRef=()=>()=>{};export const classNames=String;export const Fragment=Symbol();export const ActionButton="button",ProjectLight="span";export const createPanelStore=()=>({field:value=>({value}),view:render=>render});export const mount=()=>{};`
const code=bundle.outputFiles[0].contents
const text=new TextDecoder().decode(code).replace(/from\s*["']\.\/react-ui["']/g,`from "data:text/javascript;base64,${Buffer.from(uiStub).toString('base64')}"`)
const mod=await import('data:text/javascript;base64,'+Buffer.from(text).toString('base64'))

const t=(en)=>en
let seq=0
const uid=(p)=>p+'_'+(++seq)

/* ==================== 1. Sub-diagrams / Bounded Contexts ==================== */
{
  const erModel={
    version:1,
    name:'Enterprise',
    locked:[],
    entities:[
      {id:'e_cust',name:'Customer',type:'entity',x:0,y:0,weak:false,attributes:[{id:'a1',name:'id',type:'INT',key:true,multi:false,nocard:true}],fks:[]},
      {id:'e_ord',name:'Order',type:'entity',x:100,y:0,weak:false,attributes:[{id:'a2',name:'id',type:'INT',key:true,multi:false,nocard:true}],fks:[]},
      {id:'e_vip',name:'VipCustomer',type:'entity',x:0,y:100,weak:false,attributes:[],fks:[]},
      {id:'e_inv',name:'Invoice',type:'entity',x:200,y:0,weak:false,attributes:[{id:'a3',name:'id',type:'INT',key:true,multi:false,nocard:true}],fks:[]},
      {id:'e_wh',name:'Warehouse',type:'entity',x:400,y:0,weak:false,attributes:[{id:'a4',name:'id',type:'INT',key:true,multi:false,nocard:true}],fks:[]},
      {id:'e_bin',name:'Bin',type:'entity',x:500,y:0,weak:false,attributes:[{id:'a5',name:'id',type:'INT',key:true,multi:false,nocard:true}],fks:[]}
    ],
    relationships:[
      {id:'r_places',name:'Places',type:'relationship',x:50,y:0,attributes:[],participants:[
        {id:'p1',entityId:'e_cust',min:0,max:'N',role:'',bendX:0,bendY:0},
        {id:'p2',entityId:'e_ord',min:1,max:'1',role:'',bendX:0,bendY:0}
      ]},
      {id:'r_bills',name:'Bills',type:'relationship',x:150,y:0,attributes:[],participants:[
        {id:'p3',entityId:'e_ord',min:0,max:'1',role:'',bendX:0,bendY:0},
        {id:'p4',entityId:'e_inv',min:1,max:'1',role:'',bendX:0,bendY:0}
      ]},
      {id:'r_stores',name:'Stores',type:'relationship',x:450,y:0,attributes:[],participants:[
        {id:'p5',entityId:'e_wh',min:0,max:'N',role:'',bendX:0,bendY:0},
        {id:'p6',entityId:'e_bin',min:1,max:'1',role:'',bendX:0,bendY:0}
      ]}
    ],
    isas:[
      {id:'isa_1',name:'ISA',type:'isa',x:0,y:50,parentId:'e_cust',childIds:['e_vip'],totality:'p',exclusivity:'e'}
    ],
    constraints:[
      {id:'c_1',name:'SalesRule',kind:'inclusion',targets:['r_places','r_bills']},
      {id:'c_2',name:'WhRule',kind:'exclusion',targets:['r_stores']}
    ]
  }

  // Backwards compatibility when subdiagrams property does not exist
  assert.deepEqual(mod.listSubdiagrams(erModel),[])
  const fullSlice=mod.filterErBySubdiagram(erModel,null)
  assert.equal(fullSlice.entities.length,6)
  assert.equal(fullSlice.subdiagram,null)

  // CRUD
  const sub=mod.createSubdiagram(erModel,'Sales',['e_cust','e_ord','e_cust'],uid,{description:'Order taking',color:'#6d28d9'})
  assert.deepEqual(sub.nodeIds,['e_cust','e_ord'])
  assert.equal(mod.listSubdiagrams(erModel).length,1)

  mod.addNodesToSubdiagram(erModel,sub.id,['e_vip','e_ord'])
  assert.deepEqual(sub.nodeIds,['e_cust','e_ord','e_vip'])
  mod.removeNodesFromSubdiagram(erModel,sub.id,['e_vip'])
  assert.deepEqual(sub.nodeIds,['e_cust','e_ord'])
  mod.updateSubdiagram(erModel,sub.id,{name:'Sales Core',description:'Updated'})
  assert.equal(sub.name,'Sales Core')
  assert.equal(sub.description,'Updated')

  // Strict vs Connected ER filtering without duplicating or mutating entities
  const strictSlice=mod.filterErBySubdiagram(erModel,sub.id,{mode:'strict'})
  assert.equal(strictSlice.entities.length,2)
  assert.equal(strictSlice.entities[0],erModel.entities[0]) // exact reference, no duplication
  assert.deepEqual(strictSlice.relationships.map(r=>r.id),['r_places'])
  assert.deepEqual(strictSlice.isas.map(i=>i.id),[])
  assert.deepEqual(strictSlice.constraints.map(c=>c.id),[])
  assert.deepEqual(strictSlice.externalEntityIds,[])

  const connectedSlice=mod.filterErBySubdiagram(erModel,sub.id,{mode:'connected'})
  assert.equal(connectedSlice.entities.length,2)
  assert.deepEqual(connectedSlice.relationships.map(r=>r.id),['r_places','r_bills'])
  assert.deepEqual(connectedSlice.isas.map(i=>i.id),['isa_1'])
  assert.deepEqual(connectedSlice.constraints.map(c=>c.id),['c_1'])
  assert.deepEqual([...connectedSlice.externalEntityIds].sort(),['e_inv','e_vip'])

  // Bounded context discovery: 2 disconnected ER components (Sales+Billing 4 nodes, Warehouse 2 nodes)
  const contexts=mod.suggestBoundedContexts(erModel)
  assert.equal(contexts.length,2)
  assert.equal(contexts[0].nodeIds.length,4)
  assert.equal(contexts[1].nodeIds.length,2)
  assert.equal(contexts[0].reason,'component')

  // Large single component splitting
  const largeEr={
    version:1,name:'Large',locked:[],
    entities:Array.from({length:12},(_,i)=>({id:'e'+i,name:'Entity'+i,type:'entity',x:i*50,y:0,weak:false,attributes:[],fks:[]})),
    relationships:Array.from({length:11},(_,i)=>({
      id:'r'+i,name:'Rel'+i,type:'relationship',x:0,y:0,attributes:[],
      participants:[
        {id:'pa'+i,entityId:'e'+i,min:1,max:'1',role:'',bendX:0,bendY:0},
        {id:'pb'+i,entityId:'e'+(i+1),min:0,max:'N',role:'',bendX:0,bendY:0}
      ]
    })),
    isas:[]
  }
  const splitContexts=mod.suggestBoundedContexts(largeEr,{maxClusterSize:4})
  assert.ok(splitContexts.length>=3,'expected oversized connected ER graph to split into clusters')
  assert.equal(splitContexts.reduce((acc,c)=>acc+c.nodeIds.length,0),12)

  // Delete subdiagram
  assert.equal(mod.deleteSubdiagram(erModel,sub.id),true)
  assert.equal(mod.listSubdiagrams(erModel).length,0)

  // noER subdiagram filtering preserving target reference indicators
  const noerModel={
    name:'StoreDocs',
    collections:[
      {id:'c_ord',name:'orders',x:0,y:0,fields:[
        {id:'f1',name:'_id',type:'objectId',key:true,required:true},
        {id:'f2',name:'customerId',type:'ref',ref:'c_cust'},
        {id:'f3',name:'items',type:'array',itemType:'ref',ref:'c_prod'}
      ]},
      {id:'c_cust',name:'customers',x:200,y:0,fields:[
        {id:'f4',name:'_id',type:'objectId',key:true,required:true}
      ]},
      {id:'c_prod',name:'products',x:400,y:0,fields:[
        {id:'f5',name:'_id',type:'objectId',key:true,required:true}
      ]},
      {id:'c_audit',name:'auditLogs',x:600,y:0,fields:[
        {id:'f6',name:'_id',type:'objectId',key:true,required:true},
        {id:'f7',name:'orderRef',type:'ref',ref:'c_ord'}
      ]}
    ]
  }
  const nsub=mod.createSubdiagram(noerModel,'OrdersView',['c_ord','c_cust'],uid)
  const nSlice=mod.filterNoerBySubdiagram(noerModel,nsub.id,{mode:'connected'})
  assert.deepEqual(nSlice.collections.map(c=>c.id),['c_ord','c_cust'])
  assert.equal(nSlice.collections[0],noerModel.collections[0])
  assert.equal(nSlice.externalRefs.length,1)
  assert.equal(nSlice.externalRefs[0].targetCollectionName,'products')
  assert.equal(nSlice.externalRefs[0].array,true)
  assert.equal(nSlice.incomingRefs.length,1)
  assert.equal(nSlice.incomingRefs[0].fromCollectionName,'auditLogs')
  assert.deepEqual(nSlice.externalCollectionIds,['c_prod'])
}
console.log('PASS 1. subdiagrams.ts (CRUD, strict/connected ER & noER slices, bounded contexts)')

/* ==================== 2. Schema Linter & Model Review ==================== */
{
  const cfg=mod.normalizeLintConfig({
    namingStyle:'snake_case',
    tablePlurality:'plural',
    fkNamingTemplate:'fk_{table}_{col}',
    indexNamingTemplate:'idx_{table}_{cols}',
    minCommentCoverage:50,
    requirePrimaryKey:true,
    requireFkIndex:true,
    requireNoerId:true,
    maxNestingDepth:3,
    checkReservedWords:true
  })
  assert.equal(mod.normalizeLintConfig({minCommentCoverage:250,maxNestingDepth:0}).minCommentCoverage,100)
  assert.equal(mod.normalizeLintConfig({maxNestingDepth:0}).maxNestingDepth,1)

  const project={
    er:{model:{
      version:1,name:'Shop',locked:[],
      entities:[
        {id:'e1',name:'UserAccount',type:'entity',x:0,y:0,weak:false,attributes:[
          {id:'ea1',name:'Order',type:'INT',key:false,multi:false,nocard:true}
        ],fks:[]}
      ],
      relationships:[],isas:[]
    }},
    translater:{tables:[
      {id:'t1',name:'Users',attrs:[
        {id:'c1',name:'userId',pk:true,_type:'INT'},
        {id:'c2',name:'user_id',_type:'INT'} // collides with userId -> user_id!
      ]},
      {id:'t2',name:'OrderItem',attrs:[
        {id:'c3',name:'itemId',_type:'INT'}, // missing PK
        {id:'c4',name:'ownerRef',fk:true,_type:'INT',_fk:{tableId:'t1',columnId:'c1',table:'Users',column:'userId',name:'bad_fk'}}
      ],_indexes:[{name:'wrong_idx',columns:['itemId']}]}
    ]},
    noer:{model:{name:'Docs',collections:[
      {id:'n1',name:'SessionLog',x:0,y:0,fields:[
        {id:'nf1',name:'a',type:'object',children:[
          {id:'nf2',name:'b',type:'object',children:[
            {id:'nf3',name:'c',type:'object',children:[
              {id:'nf4',name:'tooDeep',type:'string'} // depth 4 > 3
            ]}
          ]}
        ]}
      ]}
    ]}}
  }

  const report=mod.lintProject(project,cfg,t)
  const rules=new Set(report.issues.map(i=>i.rule))
  assert.ok(rules.has('naming-object'))
  assert.ok(rules.has('naming-field'))
  assert.ok(rules.has('table-plurality'))
  assert.ok(rules.has('reserved-word'))
  assert.ok(rules.has('require-pk'))
  assert.ok(rules.has('require-fk-index'))
  assert.ok(rules.has('fk-naming'))
  assert.ok(rules.has('index-naming'))
  assert.ok(rules.has('require-noer-id'))
  assert.ok(rules.has('max-nesting-depth'))
  assert.ok(rules.has('comment-coverage'))
  assert.ok(report.stats.errors>=2)

  // Verify collision guard on userId -> user_id
  const collidingFix=report.fixes.find(f=>f.targetId==='c1'&&f.after==='user_id')
  assert.ok(collidingFix,'expected colliding fix entry')
  assert.equal(collidingFix.safe,false)

  // Apply safe fixes immutably
  const fixed=mod.applyLintFixes(project,report.fixes,t)
  assert.ok(fixed.applied.length>=5)
  assert.ok(fixed.skipped.some(s=>s.fix.targetId==='c1'))
  // Original untouched
  assert.equal(project.translater.tables[0].name,'Users')
  // Tables & columns normalized safely
  assert.equal(fixed.data.translater.tables[0].name,'users')
  assert.equal(fixed.data.translater.tables[0].attrs[0].name,'userId') // collision skipped!
  assert.equal(fixed.data.translater.tables[1].name,'order_item')
  assert.equal(fixed.data.translater.tables[1].attrs[1]._fk.table,'users') // cascaded!
  assert.equal(fixed.data.translater.tables[1].attrs[1]._fk.name,'fk_order_item_owner_ref')
  assert.ok(fixed.data.translater.tables[1]._indexes.some(ix=>ix.columns[0]==='owner_ref'||ix.columns[0]==='ownerRef'))
  assert.equal(fixed.data.translater.tables[1]._indexes[0].name,'idx_order_item_item_id')
  // noER _id added
  assert.equal(fixed.data.noer.model.collections[0].fields[0].name,'_id')
  assert.equal(fixed.data.noer.model.collections[0].fields[0].type,'objectId')

  // Disabled rules check
  const quiet=mod.lintProject(project,{...cfg,disabledRules:['require-pk','require-noer-id','max-nesting-depth']},t)
  assert.ok(!quiet.issues.some(i=>i.rule==='require-pk'||i.rule==='require-noer-id'||i.rule==='max-nesting-depth'))

  // Model review backwards compatibility check
  const rev=mod.review({
    version:1,name:'R',locked:[],
    entities:[
      {id:'a',name:' A ',type:'entity',x:0,y:0,weak:false,attributes:[{id:'k1',name:'id',type:'INT',key:true,multi:false,nocard:true}],fks:[]},
      {id:'b',name:'SELECT',type:'entity',x:100,y:0,weak:false,attributes:[{id:'k2',name:'id',type:'INT',key:true,multi:false,nocard:true}],fks:[]}
    ],
    relationships:[],isas:[]
  },t,{ignored:[],save:()=>{},apply:()=>{},editable:()=>true})
  assert.ok(rev.issues.some(i=>i.msg.includes('Trim spaces')))
  assert.ok(rev.issues.some(i=>i.msg.includes('Consider quoting this SQL identifier')))
}
console.log('PASS 2. schema-linter.ts & model-review.ts (all rules, collision-guarded auto-fixes)')

/* ==================== 3. Batch Find & Replace ==================== */
{
  const project={
    er:{model:{
      version:1,name:'Billing',locked:[],
      entities:[
        {id:'e1',name:'usr_account',description:'Legacy usr record',type:'entity',x:0,y:0,weak:false,attributes:[
          {id:'ea1',name:'usr_code',type:'VARCHAR(50)',key:true,multi:false,nocard:true}
        ],fks:[]}
      ],
      relationships:[],isas:[]
    }},
    translater:{tables:[
      {id:'t1',name:'usr_account',_comment:'Legacy usr table',attrs:[
        {id:'c1',name:'usr_code',pk:true,_type:'VARCHAR(50)',sources:[{tool:'er',id:'ea1',name:'usr_code',type:'VARCHAR(50)'}]},
        {id:'c2',name:'account_code',_type:'VARCHAR(50)'}
      ]},
      {id:'t2',name:'orders',attrs:[
        {id:'c3',name:'id',pk:true,_type:'INT'},
        {id:'c4',name:'usr_ref',fk:true,_type:'VARCHAR(50)',_fk:{tableId:'t1',columnId:'c1',table:'usr_account',column:'usr_code'}}
      ]}
    ]},
    noer:{model:{name:'Docs',collections:[
      {id:'n1',name:'usr_profiles',description:'usr profile doc',x:0,y:0,fields:[
        {id:'nf1',name:'_id',type:'objectId',key:true},
        {id:'nf2',name:'usr_points',type:'integer'}
      ]}
    ]}},
    ra:{model:{name:'Q',root:{
      id:'ra1',kind:'rel',name:'usr_account',cols:'',pred:'',map:'',cond:'',groupBy:'',aggs:'',ox:0,oy:0,
      sources:[{tool:'translater',id:'t1',name:'usr_account'}],children:[]
    }}}
  }

  // Regex search across all 4 tools:
  // e1(usr_account), ea1(usr_code), t1(usr_account), c1(usr_code), c4(usr_ref), n1(usr_profiles), nf2(usr_points), ra1(usr_account) = 8
  const matches=mod.searchProject(project,{pattern:'^usr_',regex:true,scope:'names'})
  assert.equal(matches.length,8)

  // Batch type migration across ER + translatER
  const typePrev=mod.previewBatchReplace(project,{pattern:'VARCHAR\\(50\\)',regex:true,scope:'types',tools:['er','translater']},'VARCHAR(120)',t)
  assert.equal(typePrev.validCount,4)
  assert.equal(typePrev.blockedCount,0)
  const typeRes=mod.applyBatchReplace(project,typePrev.diffs.map(d=>d.match),'VARCHAR(120)',t)
  assert.equal(typeRes.applied.length,4)
  assert.equal(typeRes.data.er.model.entities[0].attributes[0].type,'VARCHAR(120)')
  assert.equal(typeRes.data.translater.tables[0].attrs[0]._type,'VARCHAR(120)')
  assert.equal(typeRes.data.translater.tables[0].attrs[0].sources[0].type,'VARCHAR(120)')
  // Original immutable
  assert.equal(project.er.model.entities[0].attributes[0].type,'VARCHAR(50)')

  // Invalid type blocking (SQL & NoSQL)
  const badSql=mod.previewBatchReplace(project,{pattern:'VARCHAR(50)',scope:'types',tools:['translater']},'INT; DROP TABLE x',t)
  assert.equal(badSql.validCount,0)
  assert.ok(badSql.blockedCount>0)
  assert.ok(badSql.diffs[0].invalidReason)

  const badNoer=mod.previewBatchReplace(project,{pattern:'integer',scope:'types',tools:['noer']},'not_a_nosql_type',t)
  assert.equal(badNoer.validCount,0)
  assert.equal(badNoer.blockedCount,1)
  assert.ok(badNoer.diffs[0].invalidReason)

  // Name collision blocking: replacing 'usr' with 'account' makes c1 ('usr_code' -> 'account_code') collide with c2 ('account_code')!
  const collPrev=mod.previewBatchReplace(project,{pattern:'^usr_',regex:true,scope:'names',tools:['translater']},'account_',t)
  const c1Diff=collPrev.diffs.find(d=>d.match.objectId==='c1')
  assert.ok(c1Diff)
  assert.equal(c1Diff.valid,false)
  assert.ok(c1Diff.collision)
  const collApplied=mod.applyBatchReplace(project,collPrev.diffs.map(d=>d.match),'account_',t)
  assert.equal(collApplied.data.translater.tables[0].attrs[0].name,'usr_code') // blocked collision untouched!
  assert.equal(collApplied.data.translater.tables[0].name,'account_account') // non-colliding table renamed!
  assert.equal(collApplied.data.translater.tables[1].attrs[1]._fk.table,'account_account') // FK table cascaded!
  assert.equal(collApplied.data.ra.model.root.sources[0].name,'account_account') // sources provenance cascaded!

  // Unsafe ReDoS regex rejected cleanly in preview
  const redosPrev=mod.previewBatchReplace(project,{pattern:'(a+)+$',regex:true,scope:'all'},'x',t)
  assert.ok(redosPrev.error)
}
console.log('PASS 3. batch-refactor.ts (4-tool regex search, type migration, collision & invalid type blocking)')

/* ==================== 4. Unified Domains (ER + translatER + noER) ==================== */
{
  assert.equal(mod.mapSqlTypeToNoerType('INT').type,'integer')
  assert.equal(mod.mapSqlTypeToNoerType('BIGINT').type,'long')
  assert.equal(mod.mapSqlTypeToNoerType('DECIMAL(10,2)').type,'decimal128')
  assert.equal(mod.mapSqlTypeToNoerType('NUMERIC(8,2)').type,'decimal128')
  assert.equal(mod.mapSqlTypeToNoerType('REAL').type,'double')
  assert.equal(mod.mapSqlTypeToNoerType('FLOAT').type,'double')
  assert.equal(mod.mapSqlTypeToNoerType('DOUBLE PRECISION').type,'double')
  assert.equal(mod.mapSqlTypeToNoerType('BOOLEAN').type,'boolean')
  assert.equal(mod.mapSqlTypeToNoerType('DATE').type,'date')
  assert.equal(mod.mapSqlTypeToNoerType('TIMESTAMP').type,'date')
  assert.equal(mod.mapSqlTypeToNoerType('UUID').type,'uuid')
  assert.deepEqual(mod.mapSqlTypeToNoerType('VARCHAR(64)'),{type:'string',maxLength:64})
  assert.equal(mod.mapSqlTypeToNoerType('TEXT').type,'string')

  const scoreDomain={id:'dom_score',name:'Score',type:'INT',min:'0',max:'100',values:'',defaultValue:'10',description:'Test score 0..100'}
  const statusDomain={id:'dom_status',name:'Status',type:'VARCHAR(20)',min:'2',max:'20',values:'open, closed',defaultValue:'open',description:'Lifecycle status'}

  // noER numeric materialization
  const nfNum={id:'nf1',name:'score',type:'string'}
  mod.materializeDomainToNoerField(scoreDomain,nfNum)
  assert.equal(nfNum.domainId,'dom_score')
  assert.equal(nfNum.type,'integer')
  assert.equal(nfNum.minimum,0)
  assert.equal(nfNum.maximum,100)
  assert.equal(nfNum.defaultValue,10)
  assert.equal(nfNum.description,'Test score 0..100')

  // noER string materialization (keeps existing description if non-empty)
  const nfStr={id:'nf2',name:'status',type:'string',description:'Custom doc note'}
  mod.materializeDomainToNoerField(statusDomain,nfStr)
  assert.equal(nfStr.type,'string')
  assert.equal(nfStr.minLength,2)
  assert.equal(nfStr.maxLength,20)
  assert.deepEqual(nfStr.enumValues,['open','closed'])
  assert.equal(nfStr.defaultValue,'open')
  assert.equal(nfStr.description,'Custom doc note')

  // translatER materialization preserved 100%
  const trCol={id:'tc1',name:'score'}
  mod.materializeDomainToColumn(scoreDomain,trCol)
  assert.equal(trCol._type,'INT')
  assert.equal(trCol._default,'10')
  assert.equal(trCol._check,'score >= 0 AND score <= 100')
  assert.equal(trCol._comment,'Test score 0..100')

  // designIndex recognizes mapped noER domain type without false mismatch
  const proj={
    er:{model:{domains:[scoreDomain],entities:[{id:'e1',name:'Exam',attributes:[{id:'ea1',name:'score',type:'INT',domainId:'dom_score'}]}],relationships:[]}},
    translater:{tables:[{id:'t1',name:'Exam',attrs:[trCol]}]},
    noer:{model:{collections:[{id:'n1',name:'exams',fields:[nfNum]}]}}
  }
  const idx=mod.designIndex(proj,t)
  assert.equal(idx.filter(r=>r.issues.length).length,0)
  // Drift detection when noER type changes away from mapped domain type
  proj.noer.model.collections[0].fields[0].type='string'
  const drifted=mod.designIndex(proj,t)
  assert.ok(drifted.find(r=>r.tool==='noer'&&r.item.id==='nf1').issues.some(i=>i.includes('Domain')))
}
console.log('PASS 4. domains.ts (noER + translatER + ER unified domain materialization)')

/* ==================== 5. Top-Level Renaming & CSV Dictionary Import ==================== */
{
  const project={
    er:{model:{
      version:1,name:'App',locked:[],
      entities:[
        {id:'e_user',name:'User',attributes:[{id:'ea_id',name:'id',type:'INT',key:true}]},
        {id:'e_other',name:'Other',attributes:[]}
      ],
      relationships:[],isas:[],
      annotations:[{id:'an1',name:'User should be audited'}]
    }},
    translater:{tables:[
      {id:'t_user',name:'Users',sources:[{tool:'er',id:'e_user',name:'User'}],attrs:[
        {id:'tc_id',name:'id',pk:true,_type:'INT'},
        {id:'tc_email',name:'email',_type:'VARCHAR(120)'}
      ]},
      {id:'t_order',name:'Orders',attrs:[
        {id:'tc_oid',name:'id',pk:true,_type:'INT'},
        {id:'tc_uid',name:'user_id',fk:true,_type:'INT',_fk:{tableId:'t_user',columnId:'tc_id',table:'Users',column:'id'}}
      ],foreignKeys:[
        {id:'tfk1',name:'fk_orders_user',columns:['user_id'],columnIds:['tc_uid'],refTable:'Users',refTableId:'t_user',refColumns:['id'],refColumnIds:['tc_id']}
      ]}
    ]},
    noer:{model:{name:'Docs',collections:[
      {id:'n_user',name:'users',sources:[{tool:'er',id:'e_user',name:'User'}],fields:[
        {id:'nf_id',name:'_id',type:'objectId',key:true},
        {id:'nf_mail',name:'email',type:'string'}
      ]},
      {id:'n_post',name:'posts',fields:[
        {id:'nf_pid',name:'_id',type:'objectId',key:true},
        {id:'nf_author',name:'author',type:'ref',ref:'n_user'},
        {id:'nf_reviewers',name:'reviewers',type:'array',itemType:'ref',ref:'n_user'}
      ]}
    ]}},
    ra:{model:{name:'Q',root:{
      id:'ra1',kind:'rel',name:'Users',sources:[{tool:'translater',id:'t_user',name:'Users'}],children:[]
    }}},
    report:{requirements:'The User table links to Orders.'}
  }

  // Top-level translatER table rename -> cascades _fk.table, table.foreignKeys[].refTable, and designQT sources
  {
    const copy=structuredClone(project)
    const rows=mod.designIndex(copy,t)
    const tblRow=rows.find(r=>r.tool==='translater'&&!r.owner&&r.item.id==='t_user')
    const imp=mod.renameImpact(copy,rows,new Set([tblRow]),'Accounts',t)
    assert.equal(imp.blocking.length,0)
    assert.ok(imp.indirect.some(i=>i.tool==='translater'&&i.detail.includes('FK target table')))
    assert.ok(imp.indirect.some(i=>i.tool==='translater'&&i.detail.includes('Table FK target')))
    assert.ok(imp.indirect.some(i=>i.tool==='ra'))
    assert.equal(mod.renameObjects(rows,new Set([tblRow]),'Accounts'),true)
    assert.equal(copy.translater.tables[0].name,'Accounts')
    assert.equal(copy.translater.tables[1].attrs[1]._fk.table,'Accounts')
    assert.equal(copy.translater.tables[1].foreignKeys[0].refTable,'Accounts')
    assert.equal(copy.ra.model.root.sources[0].name,'Accounts')
  }

  // Top-level ER entity rename co-selected with translatER table & noER collection
  {
    const copy=structuredClone(project)
    const rows=mod.designIndex(copy,t)
    const erRow=rows.find(r=>r.tool==='er'&&!r.owner&&r.item.id==='e_user')
    const trRow=rows.find(r=>r.tool==='translater'&&!r.owner&&r.item.id==='t_user')
    const noRow=rows.find(r=>r.tool==='noer'&&!r.owner&&r.item.id==='n_user')
    const imp=mod.renameImpact(copy,rows,new Set([erRow,trRow,noRow]),'Member',t)
    assert.equal(imp.blocking.length,0)
    assert.ok(imp.indeterminate.some(i=>i.tool==='er'&&i.path==='Annotation'))
    assert.ok(imp.indeterminate.some(i=>i.tool==='report'))
    assert.ok(imp.indirect.some(i=>i.tool==='noer'&&i.path.includes('author')))
    assert.equal(mod.renameFields(rows,new Set([erRow,trRow,noRow]),'Member'),true)
    assert.equal(copy.er.model.entities[0].name,'Member')
    assert.equal(copy.translater.tables[0].sources[0].name,'Member')
    assert.equal(copy.noer.model.collections[0].sources[0].name,'Member')
    assert.equal(copy.noer.model.collections[1].fields[1].ref,'n_user') // ID-based ref preserved
  }

  // A nested rename must not redirect a same-named sibling or root index.
  {
    const collection={id:'c',name:'tenant.users',fields:[
      {id:'root',name:'code',type:'string'},
      ...['billing','shipping'].map(id=>({id,name:id,type:'object',children:[{id:id+'Code',name:'code',type:'string'}]}))
    ],indexes:[{keys:['code','billing.code','shipping.code','billing.$**'].map(field=>({field}))}],
       shardKey:{fields:[{field:'billing.code'}]}}
    const rows=mod.designIndex({noer:{model:{collections:[collection]}}},t)
    const selection=new Set(rows.filter(r=>['billingCode','billing'].includes(r.item.id)))
    assert.equal(mod.renameFields(rows,selection,'number'),true)
    assert.deepEqual(collection.indexes[0].keys.map(k=>k.field),['code','number.number','shipping.code','number.$**'])
    assert.equal(collection.shardKey.fields[0].field,'number.number')
  }

  // Top-level collision blocked
  {
    const copy=structuredClone(project)
    const rows=mod.designIndex(copy,t)
    const erRow=rows.find(r=>r.tool==='er'&&!r.owner&&r.item.id==='e_user')
    assert.equal(mod.renameFields(rows,new Set([erRow]),'Other'),false)
  }

  // Bidirectional CSV / TSV Dictionary Import
  const csv=[
    'tool,path,type,description',
    'translatER,Users / email,VARCHAR(255),"Primary, verified email"',
    'noER,users / email,string,Mongo contact email',
    'designER,User,,Core user entity',
    'translatER,Users,INT,Should reject type on top-level table',
    'translatER,Users / email,BAD TYPE; DROP,Should reject invalid SQL type',
    'noER,users / missing_field,string,Unmatched row'
  ].join('\r\n')

  const impResult=mod.applyDictionaryImport(project,csv,t)
  assert.equal(impResult.preview.error,undefined)
  assert.equal(impResult.preview.unmatched.length,1)
  assert.equal(impResult.preview.invalid.length,2)
  assert.equal(impResult.data.translater.tables[0].attrs[1]._type,'VARCHAR(255)')
  assert.equal(impResult.data.translater.tables[0].attrs[1]._comment,'Primary, verified email')
  assert.equal(impResult.data.noer.model.collections[0].fields[1].description,'Mongo contact email')
  assert.equal(impResult.data.er.model.entities[0].description,'Core user entity')
  // Original untouched
  assert.equal(project.translater.tables[0].attrs[1]._type,'VARCHAR(120)')

  // TSV format support
  const tsv='path\tdescription\nOrders / user_id\tBuyer foreign key'
  const tsvRes=mod.applyDictionaryImport(project,tsv,t)
  assert.equal(tsvRes.preview.delimiter,'\t')
  assert.equal(tsvRes.applied,1)
  assert.equal(tsvRes.data.translater.tables[1].attrs[1]._comment,'Buyer foreign key')
}
console.log('PASS 5. design-index.ts (top-level entity/table/collection rename cascades & CSV/TSV import)')
console.log('ALL TRACK 2 TESTS PASSED')
