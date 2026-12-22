import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import ts from 'typescript'

const js=ts.transpileModule(readFileSync(new URL('./schema-merge.ts',import.meta.url),'utf8'),{
  compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}
}).outputText
const {mergeSchema,analyzeMerge3Way,applyMerge3Way}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'))

const link=(id,role)=>role?[{tool:'er',id,role}]:[{tool:'er',id}]

// 1. Legacy mergeSchema backward compatibility
{
  const previous=[{id:'p',name:'Custom',sources:link('e'),attrs:[{id:'p1',name:'Code',sources:link('a'),pk:true},{name:'Note',id:'manual'}]}]
  const generated=[{id:'t',name:'Students',sources:link('e'),attrs:[{id:'c',name:'id',pk:true,sources:link('a')}]},
    {id:'t2',name:'Enroll',attrs:[{id:'student',name:'s',_fk:{table:'Students',column:'id'}}]}]
  const result=mergeSchema(previous,structuredClone(generated),true,()=> 'fk')
  assert.equal(result.length,2)
  assert.deepEqual(result[0],previous[0])
  assert.deepEqual(result[1].attrs[0]._fk,{table:'Custom',column:'Code',tableId:'p',columnId:'p1',id:'fk'})
  const replaced=mergeSchema(previous,structuredClone(generated),false,()=> 'fk')
  assert.equal(replaced[0].attrs[0].id,'p1')
  assert.equal(replaced[0].id,'p')
  assert.equal(previous[0].attrs[0].name,'Code')
}

// 2. True 3-way safe auto-merge + preservation of manual edits, comments, defaults, checks, FK actions & manual columns
{
  let seq=0
  const uid=k=>k+(++seq)
  const baseline=[
    {id:'t1',name:'Students',sources:link('e1'),attrs:[
      {id:'a1',name:'id',sources:link('c1'),pk:true,_nn:true,_type:'INT'},
      {id:'a2',name:'email',sources:link('c2'),_type:'VARCHAR(255)',_nn:false},
      {id:'a3',name:'fax',sources:link('c3'),_type:'VARCHAR(32)'}
    ]}
  ]
  // User customized email default/check/comment and added manual column notes, kept fax untouched
  const current=[
    {id:'t1',name:'Students',sources:link('e1'),attrs:[
      {id:'a1',name:'id',sources:link('c1'),pk:true,_nn:true,_type:'INT'},
      {id:'a2',name:'email',sources:link('c2'),_type:'VARCHAR(255)',_nn:false,_default:"'n/a'",_check:"email LIKE '%@%'",_comment:'Primary'},
      {id:'a3',name:'fax',sources:link('c3'),_type:'VARCHAR(32)'},
      {id:'m1',name:'notes',_type:'TEXT'}
    ]}
  ]
  // ER updated email type -> VARCHAR(320), removed fax, added phone
  const generated=[
    {id:'gt1',name:'Students',sources:link('e1'),attrs:[
      {id:'gc1',name:'id',sources:link('c1'),pk:true,_nn:true,_type:'INT'},
      {id:'gc2',name:'email',sources:link('c2'),_type:'VARCHAR(320)',_nn:false},
      {id:'gc4',name:'phone',sources:link('c4'),_type:'VARCHAR(40)'}
    ]}
  ]

  const plan=analyzeMerge3Way(baseline,current,generated)
  assert.equal(plan.hasConflicts,false)
  assert.equal(plan.safe.length,3)
  assert.ok(plan.safe.some(x=>x.kind==='auto-update'&&x.columnName==='email'))
  assert.ok(plan.safe.some(x=>x.kind==='auto-add'&&x.columnName==='phone'))
  assert.ok(plan.safe.some(x=>x.kind==='auto-remove'&&x.columnName==='fax'))

  const res1=applyMerge3Way(baseline,current,generated,{},uid)
  assert.equal(res1.tables.length,1)
  const cols=res1.tables[0].attrs
  assert.equal(cols.find(c=>c.name==='fax'),undefined)
  assert.ok(cols.find(c=>c.name==='phone'))
  assert.ok(cols.find(c=>c.name==='notes'))
  const email=cols.find(c=>c.name==='email')
  assert.equal(email._type,'VARCHAR(320)')
  assert.equal(email._default,"'n/a'")
  assert.equal(email._check,"email LIKE '%@%'")
  assert.equal(email._comment,'Primary')

  // Idempotency: running 3-way again with nextBaseline & same generated produces 0 changes & 0 duplicates
  const plan2=analyzeMerge3Way(res1.nextBaseline,res1.tables,generated)
  assert.equal(plan2.hasChanges,false)
  assert.equal(plan2.items.length,0)
  const res2=applyMerge3Way(res1.nextBaseline,res1.tables,generated,{},uid)
  assert.deepEqual(res2.tables,res1.tables)
}

// 3. Conflicts: conflict-rename, conflict-edit, conflict-delete-vs-edit
{
  let seq=10
  const uid=k=>k+(++seq)
  const baseline=[
    {id:'t1',name:'Students',sources:link('e1'),attrs:[
      {id:'a1',name:'id',sources:link('c1'),pk:true,_type:'INT'},
      {id:'a2',name:'gpa',sources:link('c2'),_type:'DECIMAL(4,2)'},
      {id:'a3',name:'legacy_code',sources:link('c3'),_type:'VARCHAR(16)'}
    ]}
  ]
  const current=[
    {id:'t1',name:'Pupils',sources:link('e1'),attrs:[
      {id:'a1',name:'id',sources:link('c1'),pk:true,_type:'INT'},
      {id:'a2',name:'gpa',sources:link('c2'),_type:'FLOAT'},
      {id:'a3',name:'legacy_code',sources:link('c3'),_type:'VARCHAR(32)',_comment:'Still used'}
    ]}
  ]
  const generated=[
    {id:'gt1',name:'Learners',sources:link('e1'),attrs:[
      {id:'gc1',name:'id',sources:link('c1'),pk:true,_type:'INT'},
      {id:'gc2',name:'gpa',sources:link('c2'),_type:'DECIMAL(5,2)'}
    ]}
  ]

  const plan=analyzeMerge3Way(baseline,current,generated)
  assert.equal(plan.hasConflicts,true)
  const renameConflict=plan.conflicts.find(c=>c.kind==='conflict-rename'&&c.scope==='table')
  const editConflict=plan.conflicts.find(c=>c.kind==='conflict-edit'&&c.columnName==='gpa')
  const delConflict=plan.conflicts.find(c=>c.kind==='conflict-delete-vs-edit'&&c.columnName==='legacy_code')
  assert.ok(renameConflict,'Expected table conflict-rename')
  assert.ok(editConflict,'Expected column conflict-edit')
  assert.ok(delConflict,'Expected column conflict-delete-vs-edit')

  // Resolve: keep manual name Pupils, accept ER type DECIMAL(5,2) for gpa, keep manual legacy_code
  const decisions={
    [renameConflict.id]:'keep-manual',
    [editConflict.id]:'accept-er',
    [delConflict.id]:'keep-manual'
  }
  const merged=applyMerge3Way(baseline,current,generated,decisions,uid)
  assert.equal(merged.tables[0].name,'Pupils')
  assert.equal(merged.tables[0].attrs.find(a=>a.name==='gpa')._type,'DECIMAL(5,2)')
  assert.ok(merged.tables[0].attrs.find(a=>a.name==='legacy_code'))

  // Re-run with same generated -> idempotent (0 changes, 0 conflicts!)
  const planAfter=analyzeMerge3Way(merged.nextBaseline,merged.tables,generated)
  assert.equal(planAfter.hasChanges,false)
  assert.equal(planAfter.hasConflicts,false)
}

// 4. Ambiguous mapping: same-name-different-source & duplicate target source + Rebind
{
  let seq=50
  const uid=k=>k+(++seq)
  const baseline=[{id:'t0',name:'Other',sources:link('e0'),attrs:[]}]
  const current=[
    {id:'t0',name:'Other',sources:link('e0'),attrs:[]},
    {id:'tA',name:'Users',sources:link('e_old'),attrs:[{id:'ca',name:'id',pk:true,_type:'INT'}]},
    {id:'tDup1',name:'DupA',sources:link('e_dup'),attrs:[]},
    {id:'tDup2',name:'DupB',sources:link('e_dup'),attrs:[]}
  ]
  const generated=[
    {id:'g0',name:'Other',sources:link('e0'),attrs:[]},
    {id:'g1',name:'Users',sources:link('e_new'),attrs:[{id:'gc1',name:'id',pk:true,_type:'INT'}]},
    {id:'g2',name:'DupEntity',sources:link('e_dup'),attrs:[]}
  ]

  const plan=analyzeMerge3Way(baseline,current,generated)
  const ambSameName=plan.conflicts.find(c=>c.kind==='conflict-ambiguous'&&c.tableName==='Users')
  const ambDup=plan.conflicts.find(c=>c.kind==='conflict-ambiguous'&&c.tableName==='DupEntity')
  assert.ok(ambSameName && ambSameName.reason==='same-name-different-source')
  assert.ok(ambDup && ambDup.reason==='duplicate-target-source' && ambDup.candidates.length===2)

  // Rebind Users -> tA and DupEntity -> tDup1
  const res=applyMerge3Way(baseline,current,generated,{
    [ambSameName.id]:{choice:'rebind',targetId:'tA'},
    [ambDup.id]:{choice:'rebind',targetId:'tDup1'}
  },uid)
  assert.deepEqual(res.tables.find(t=>t.id==='tA').sources,link('e_new'))
  assert.deepEqual(res.tables.find(t=>t.id==='tDup1').sources,link('e_dup'))
  assert.equal(res.tables.find(t=>t.id==='tDup2').sources,undefined)

  // Re-run is now unambiguous and idempotent
  const plan2=analyzeMerge3Way(res.nextBaseline,res.tables,generated)
  assert.equal(plan2.hasConflicts,false)
  assert.equal(plan2.hasChanges,false)
}

// 5. Same-source FK columns distinguished by stable role (recursive relationship!)
{
  let seq=100
  const uid=k=>k+(++seq)
  const baseline=[
    {id:'e',name:'Emp',sources:link('e1'),attrs:[
      {id:'pk1',name:'id',sources:link('a1'),pk:true,_type:'INT'},
      {id:'fk1',name:'mgr_id',sources:link('a1'),fk:true,_type:'INT',_fk:{table:'Emp',column:'id',tableId:'e',columnId:'pk1',group:'rel:r1:p1:Emp'}},
      {id:'fk2',name:'sub_id',sources:link('a1'),fk:true,_type:'INT',_fk:{table:'Emp',column:'id',tableId:'e',columnId:'pk1',group:'rel:r1:p2:Emp'}}
    ]}
  ]
  const current=structuredClone(baseline)
  current[0].attrs[1]._fk.onDelete='SET NULL' // manual FK action!
  const generated=[
    {id:'ge',name:'Staff',sources:link('e1'),attrs:[
      {id:'gpk',name:'id',sources:link('a1'),pk:true,_type:'INT'},
      {id:'gfk1',name:'mgr_id',sources:link('a1'),fk:true,_type:'INT',_fk:{table:'Staff',column:'id',group:'rel:r1:p1:Staff'}},
      {id:'gfk2',name:'sub_id',sources:link('a1'),fk:true,_type:'INT',_fk:{table:'Staff',column:'id',group:'rel:r1:p2:Staff'}}
    ]}
  ]
  const plan=analyzeMerge3Way(baseline,current,generated)
  assert.equal(plan.hasConflicts,false,'Recursive FK roles must match unambiguously even after entity rename')
  const merged=applyMerge3Way(baseline,current,generated,{},uid)
  assert.equal(merged.tables[0].name,'Staff')
  assert.equal(merged.tables[0].attrs.find(a=>a.name==='mgr_id')._fk.onDelete,'SET NULL')
  assert.equal(merged.tables[0].attrs.find(a=>a.name==='mgr_id')._fk.table,'Staff')
  assert.equal(analyzeMerge3Way(merged.nextBaseline,merged.tables,generated).hasChanges,false)
}

// 6. Manual table name collision (keep-manual idempotency) & user-deleted-but-ER-edited conflict
{
  let seq=200
  const uid=k=>k+(++seq)
  const baseline=[
    {id:'t1',name:'Users',sources:link('e1'),attrs:[{id:'a1',name:'id',sources:link('c1'),pk:true,_type:'INT'}]},
    {id:'t2',name:'Logs',sources:link('e2'),attrs:[{id:'a2',name:'id',sources:link('c2'),pk:true,_type:'INT'}]}
  ]
  const current=[
    {id:'t1',name:'Users',sources:link('e1'),attrs:[{id:'a1',name:'id',sources:link('c1'),pk:true,_type:'INT'}]},
    // User deleted Logs, and created a manual table Audit
    {id:'m1',name:'Audit',attrs:[{id:'ma1',name:'note',_type:'TEXT'}]}
  ]
  const generated=[
    {id:'g1',name:'Users',sources:link('e1'),attrs:[{id:'ga1',name:'id',sources:link('c1'),pk:true,_type:'INT'}]},
    {id:'g2',name:'Logs',sources:link('e2'),attrs:[{id:'ga2',name:'id',sources:link('c2'),pk:true,_type:'BIGINT'}]},
    {id:'g3',name:'Audit',sources:link('e3'),attrs:[{id:'ga3',name:'id',sources:link('c3'),pk:true,_type:'INT'}]}
  ]
  const plan=analyzeMerge3Way(baseline,current,generated)
  const delEdit=plan.conflicts.find(c=>c.kind==='conflict-delete-vs-edit'&&c.tableName==='Logs')
  const ambManual=plan.conflicts.find(c=>c.kind==='conflict-ambiguous'&&c.tableName==='Audit'&&c.reason==='name-collides-with-manual')
  assert.ok(delEdit,'Expected manual-deleted vs ER-edited conflict on Logs')
  assert.ok(ambManual,'Expected name-collides-with-manual conflict on Audit')

  const res=applyMerge3Way(baseline,current,generated,{
    [delEdit.id]:'keep-manual',
    [ambManual.id]:'keep-manual'
  },uid)
  assert.equal(res.tables.find(t=>t.name==='Logs'),undefined)
  assert.equal(res.tables.find(t=>t.id==='m1').sources,undefined)
  // Re-run with same generated -> 0 changes, 0 conflicts (fully idempotent!)
  const plan2=analyzeMerge3Way(res.nextBaseline,res.tables,generated)
  assert.equal(plan2.hasChanges,false)
  assert.equal(plan2.hasConflicts,false)
}

console.log('PASS legacy mergeSchema, 3-way auto-merge, conflict classes, rebinding, recursive FK roles & idempotency')
