import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {fileURLToPath} from 'node:url'

process.chdir(fileURLToPath(new URL('.',import.meta.url)))

const bundle=await build({
  stdin:{
    contents:[
      "export * from './semantic-diff.ts'",
      "export {differences} from './history-diff.ts'",
      "export * from './review-snapshot.ts'",
      "export {retainVersions,togglePinVersion,MAX_UNPINNED_VERSIONS,MAX_PINNED_MILESTONES,MAX_TOTAL_VERSIONS} from './recovery-history.ts'",
      "export {validateHistoryEntries} from './recovery-backup.ts'",
      "export {normalizeAnnotations,normalizeSavedViews,addAnnotation,updateAnnotation,toggleResolveAnnotation,removeAnnotation,mergeAnnotations,addViewBookmark,renameViewBookmark,removeViewBookmark} from './tool-annotations.ts'",
      "export {CollabAuditLedger,requestHostImportApproval} from '../tools/collab/audit.ts'"
    ].join('\n'),
    resolveDir:process.cwd()
  },
  bundle:true,
  format:'esm',
  external:['./react-ui'],
  write:false
})

const uiStub=`export const reactElement=(...a)=>({v:a});export const nativeRef=()=>()=>{};export const classNames=String;export const Fragment=Symbol();export const ActionButton="button",ProjectLight="span";export const createPanelStore=()=>({field:value=>({value}),view:render=>render});export const mount=()=>{};`
const code=new TextDecoder().decode(bundle.outputFiles[0].contents)
  .replace(/from\s*["']\.\/react-ui["']/g,`from "data:text/javascript;base64,${Buffer.from(uiStub).toString('base64')}"`)
const mod=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))

const t=(en)=>en

/* ==================== 1. 4-Tool Semantic Diff & Markdown Changelog ==================== */
{
  const beforeProject={
    er:{
      model:{
        name:'Shop',
        entities:[
          {
            id:'e_user',name:'User',x:0,y:0,weak:false,
            attributes:[
              {id:'a_uid',name:'id',type:'BIGINT',key:true,multi:false,nocard:true},
              {id:'a_bio',name:'bio',type:'VARCHAR(255)',key:false,multi:false,nocard:true},
              {id:'a_legacy',name:'legacyCode',type:'VARCHAR(32)',key:false,multi:false,nocard:true}
            ],
            fks:[]
          },
          {
            id:'e_temp',name:'TempLog',x:200,y:0,weak:false,
            attributes:[{id:'a_tid',name:'id',type:'INT',key:true,multi:false,nocard:true}],
            fks:[]
          }
        ],
        relationships:[
          {
            id:'r_has',name:'HasLog',x:100,y:0,attributes:[],
            participants:[
              {id:'p1',entityId:'e_user',min:0,max:'N',role:''},
              {id:'p2',entityId:'e_temp',min:1,max:'1',role:''}
            ]
          }
        ],
        isas:[
          {id:'isa1',name:'UserKinds',parentId:'e_user',childIds:['e_temp'],totality:'partial',exclusivity:'overlapping'}
        ]
      }
    },
    translater:{
      tables:[
        {
          id:'t_users',name:'USERS',
          attrs:[
            {id:'c_uid',name:'id',pk:true,_type:'BIGINT',_nn:true},
            {id:'c_email',name:'email',_type:'VARCHAR(255)',_nn:false,_uniq:true},
            {id:'c_age',name:'age',_type:'INT',_nn:false},
            {id:'c_drop',name:'deprecated_col',_type:'TEXT',_nn:false}
          ],
          _indexes:[{name:'idx_users_age',columns:['age'],unique:false}],
          _checks:[{name:'chk_age',expr:'age >= 0'}]
        },
        {
          id:'t_orders',name:'ORDERS',
          attrs:[
            {id:'c_oid',name:'id',pk:true,_type:'INT',_nn:true},
            {id:'c_uemail',name:'user_email',fk:true,_type:'VARCHAR(255)',_fk:{table:'USERS',column:'email'}}
          ]
        },
        {
          id:'t_old',name:'OLD_AUDIT',
          attrs:[{id:'c_old',name:'id',pk:true,_type:'INT',_nn:true}]
        }
      ]
    },
    noer:{
      model:{
        name:'ShopDocs',
        collections:[
          {
            id:'col_u',name:'users',x:0,y:0,
            fields:[
              {id:'f_id',name:'_id',type:'objectId',required:true,unique:true,key:true},
              {id:'f_profile',name:'profile',type:'object',required:false,children:[
                {id:'ch_bio',name:'bio',type:'string',required:false},
                {id:'ch_old',name:'oldNote',type:'string',required:false}
              ]}
            ],
            indexes:[{id:'ix1',name:'idx_email',keys:[{field:'email',order:1}]}],
            shardKey:{keys:[{field:'_id',order:'hashed'}]}
          },
          {
            id:'col_dead',name:'legacy_sessions',x:300,y:0,
            fields:[{id:'f_sid',name:'_id',type:'string',required:true,key:true}]
          }
        ]
      }
    },
    ra:{
      model:{
        version:1,
        name:'ActiveUsers',
        root:{
          id:'n_proj',kind:'project',cols:'id, email',
          children:[
            {
              id:'n_sel',kind:'select',pred:'age > 18',
              children:[
                {id:'n_rel',kind:'relation',name:'USERS',cols:'id, email, age',children:[]}
              ]
            }
          ]
        }
      }
    }
  }

  const afterProject={
    er:{
      model:{
        name:'Shop',
        entities:[
          {
            id:'e_user',name:'User',x:0,y:0,weak:false,
            attributes:[
              {id:'a_uid',name:'id',type:'BIGINT',key:true,multi:false,nocard:true},
              {id:'a_bio',name:'bio',type:'VARCHAR(64)',key:false,multi:false,nocard:false,min:1},
              {id:'a_nick',name:'nickname',type:'VARCHAR(64)',key:false,multi:false,nocard:true}
            ],
            fks:[]
          },
          {
            id:'e_order',name:'Order',x:300,y:0,weak:false,
            attributes:[{id:'a_oid',name:'id',type:'BIGINT',key:true,multi:false,nocard:true}],
            fks:[]
          }
        ],
        relationships:[
          {
            id:'r_has',name:'HasLog',x:100,y:0,attributes:[],
            participants:[
              {id:'p1',entityId:'e_user',min:1,max:'1',role:''}
            ]
          }
        ],
        isas:[
          {id:'isa1',name:'UserKinds',parentId:'e_user',childIds:['e_order'],totality:'total',exclusivity:'disjoint'}
        ]
      }
    },
    translater:{
      tables:[
        {
          id:'t_users',name:'USERS',
          attrs:[
            {id:'c_uid',name:'id',pk:true,_type:'BIGINT',_nn:true},
            {id:'c_email',name:'email',_type:'VARCHAR(64)',_nn:true,_uniq:false}, // narrowed + added NOT NULL + removed UNIQUE target!
            {id:'c_age',name:'age',_type:'BIGINT',_nn:false}, // safe widening INT -> BIGINT
            {id:'c_nick',name:'nickname',_type:'VARCHAR(64)',_nn:false} // safe addition
          ],
          _indexes:[
            {name:'idx_users_age',columns:['age'],unique:false},
            {name:'idx_users_nick',columns:['nickname'],unique:false}
          ],
          _checks:[{name:'chk_age',expr:'age >= 13'}]
        },
        {
          id:'t_orders',name:'ORDERS',
          attrs:[
            {id:'c_oid',name:'id',pk:false,_type:'INT',_nn:true}, // changed PK!
            {id:'c_uemail',name:'user_email',fk:true,_type:'VARCHAR(255)',_fk:{table:'USERS',column:'email'}} // FK target no longer unique!
          ]
        },
        {
          id:'t_invoices',name:'INVOICES',
          attrs:[{id:'c_inv',name:'id',pk:true,_type:'BIGINT',_nn:true}]
        }
      ]
    },
    noer:{
      model:{
        name:'ShopDocs',
        collections:[
          {
            id:'col_u',name:'users',x:0,y:0,
            fields:[
              {id:'f_id',name:'_id',type:'objectId',required:true,unique:true,key:true},
              {id:'f_profile',name:'profile',type:'object',required:false,children:[
                {id:'ch_bio',name:'bio',type:'string',required:true}, // became required (breaking)
                {id:'ch_tag',name:'tagline',type:'string',required:false} // safe addition
              ]},
              {id:'f_org',name:'orgRef',type:'ref',required:true,ref:'col_missing'} // required + broken ref
            ],
            indexes:[
              {id:'ix1',name:'idx_email',keys:[{field:'email',order:1}]},
              {id:'ix2',name:'idx_org',keys:[{field:'orgRef',order:1}]}
            ],
            shardKey:{keys:[{field:'orgRef',order:1}]} // changed shard key (breaking)
          },
          {
            id:'col_events',name:'events',x:300,y:0,
            fields:[{id:'f_eid',name:'_id',type:'objectId',required:true,key:true}]
          }
        ]
      }
    },
    ra:{
      model:{
        version:1,
        name:'ActiveUsers',
        root:{
          id:'n_proj',kind:'project',cols:'id', // dropped projected column email (breaking)
          children:[
            {
              id:'n_sel',kind:'select',pred:'age >= 21', // changed predicate (caution)
              children:[
                {id:'n_rel',kind:'relation',name:'USERS',cols:'id, email, age, nickname',children:[]}
              ]
            }
          ]
        }
      }
    }
  }

  const diff=mod.semanticDiff(beforeProject,afterProject,t)
  assert.equal(diff.hasBreaking,true,'Expected breaking changes across tools')
  assert.ok(diff.counts.byTool.er>0,'ER changes detected')
  assert.ok(diff.counts.byTool.translater>0,'translatER changes detected')
  assert.ok(diff.counts.byTool.noer>0,'noER changes detected')
  assert.ok(diff.counts.byTool.ra>0,'designQT (RA) changes detected')

  // Verify specific breaking classifications
  assert.ok(diff.byTool.er.some(c=>c.severity==='breaking'&&c.entityType==='entity'&&c.action==='removed'&&c.objectName==='TempLog'))
  assert.ok(diff.byTool.er.some(c=>c.severity==='breaking'&&c.entityType==='attribute'&&c.action==='removed'&&c.objectName==='legacyCode'))
  assert.ok(diff.byTool.translater.some(c=>c.severity==='breaking'&&c.entityType==='table'&&c.action==='removed'&&c.objectName==='OLD_AUDIT'))
  assert.ok(diff.byTool.translater.some(c=>c.severity==='breaking'&&c.entityType==='column'&&c.action==='removed'&&c.objectName==='deprecated_col'))
  assert.ok(diff.byTool.translater.some(c=>c.severity==='breaking'&&c.objectName==='email'&&c.before==='VARCHAR(255)'&&c.after==='VARCHAR(64)'))
  assert.ok(diff.byTool.translater.some(c=>c.severity==='breaking'&&c.objectName==='email'&&c.after==='NOT NULL'))
  assert.ok(diff.byTool.translater.some(c=>c.severity==='breaking'&&c.entityType==='pk'&&c.parentName==='ORDERS'))
  assert.ok(diff.byTool.translater.some(c=>c.severity==='breaking'&&c.entityType==='unique'&&c.objectName==='email'))
  assert.ok(diff.byTool.translater.some(c=>c.severity==='breaking'&&c.entityType==='fk'&&c.parentName==='ORDERS'))
  assert.ok(diff.byTool.translater.some(c=>c.severity==='safe'&&c.entityType==='table'&&c.action==='added'&&c.objectName==='INVOICES'))
  assert.ok(diff.byTool.translater.some(c=>c.severity==='caution'&&c.objectName==='age'&&c.before==='INT'&&c.after==='BIGINT'))

  assert.ok(diff.byTool.noer.some(c=>c.severity==='breaking'&&c.entityType==='collection'&&c.action==='removed'&&c.objectName==='legacy_sessions'))
  assert.ok(diff.byTool.noer.some(c=>c.severity==='breaking'&&c.entityType==='field'&&c.action==='removed'&&c.objectName==='profile.oldNote'))
  assert.ok(diff.byTool.noer.some(c=>c.severity==='breaking'&&c.entityType==='field'&&c.objectName==='profile.bio'))
  assert.ok(diff.byTool.noer.some(c=>c.severity==='breaking'&&c.entityType==='shardKey'))
  assert.ok(diff.byTool.noer.some(c=>c.severity==='safe'&&c.entityType==='collection'&&c.action==='added'&&c.objectName==='events'))

  assert.ok(diff.byTool.ra.some(c=>c.severity==='breaking'&&c.entityType==='operator'&&c.before==='id, email'&&c.after==='id'))
  assert.ok(diff.byTool.ra.some(c=>c.severity==='caution'&&c.entityType==='operator'&&c.before==='age > 18'&&c.after==='age >= 21'))

  // Verify Markdown changelog formatting
  const md=mod.formatMarkdownChangelog(diff,{title:'Release v2.0',fromLabel:'v1.0',toLabel:'v2.0',date:'2026-12-25'},t)
  assert.ok(md.includes('# Release v2.0'))
  assert.ok(md.includes('## Breaking Changes'))
  assert.ok(md.includes('## Schema Additions'))
  assert.ok(md.includes('## Non-Breaking Updates'))
  assert.ok(md.includes('[designER]')&&md.includes('[translatER]')&&md.includes('[noER]')&&md.includes('[designQT]'))

  // Verify legacy differences() in history-diff.ts still works
  const rawDiffs=mod.differences({er:{name:'A'}},{er:{name:'B'}})
  assert.equal(rawDiffs.length,1)
  assert.equal(rawDiffs[0].kind,'edit')
  console.log('PASS 1: 4-tool semantic diff & Markdown changelog')
}

/* ==================== 2. Read-Only Review Snapshots & Comment-Only Merge ==================== */
{
  const originalData={
    er:{
      model:{
        name:'Billing',
        entities:[{id:'e1',name:'Account',x:10,y:20,weak:false,attributes:[{id:'a1',name:'id',type:'INT',key:true,multi:false,nocard:true}],fks:[]}],
        relationships:[],
        isas:[],
        annotations:[{id:'er_c1',name:'Initial note',author:'Alice',at:1000,target:'e1',parentId:'',x:0,y:0,color:'',region:false,resolved:false}]
      }
    },
    translater:{
      tables:[{id:'t1',name:'ACCOUNTS',attrs:[{id:'c1',name:'id',pk:true,_type:'INT',_nn:true}]}],
      annotations:[{id:'tr_c1',targetId:'t1',targetLabel:'ACCOUNTS',author:'Alice',text:'Check index',createdAt:1000}]
    },
    noer:{
      model:{
        name:'BillingDocs',
        collections:[{id:'col1',name:'accounts',x:0,y:0,fields:[{id:'f1',name:'_id',type:'objectId',required:true,key:true}]}],
        annotations:[]
      }
    },
    ra:{
      model:{
        version:1,name:'Q1',
        root:{id:'r1',kind:'relation',name:'ACCOUNTS',cols:'id',children:[]},
        annotations:[]
      }
    }
  }

  const pkg=await mod.exportReviewSnapshot(
    {format:'deepDB/2',name:'Billing',data:originalData},
    {reviewer:'Bob',title:'Billing Q4 Review',note:'Please verify PKs'}
  )
  assert.equal(pkg.format,'nkdb/review-1')
  assert.equal(pkg.readonly,true)
  assert.match(pkg.digest,/^[a-f0-9]{64}$/)

  // Valid verification (object and JSON string)
  const v1=await mod.verifyReviewSnapshot(pkg)
  assert.equal(v1.ok,true)
  const v2=await mod.verifyReviewSnapshot(JSON.stringify(pkg))
  assert.equal(v2.ok,true)

  // Tamper rejection: mutate a single entity name inside payload
  const tampered=structuredClone(pkg)
  tampered.payload.data.er.model.entities[0].name='HackedAccount'
  const bad=await mod.verifyReviewSnapshot(tampered)
  assert.equal(bad.ok,false)
  assert.match(bad.error||'',/Integrity/i)

  // Reject missing readonly flag
  const notReadonly=structuredClone(pkg)
  notReadonly.readonly=false
  const badRo=await mod.verifyReviewSnapshot(notReadonly)
  assert.equal(badRo.ok,false)

  // Reviewer adds/updates comments WITHOUT changing signed payload
  const reviewed=structuredClone(pkg)
  reviewed.annotations.er.push({id:'er_c2',name:'Add currency attribute',author:'Bob',at:2000,target:'e1',resolved:false})
  reviewed.annotations.translater[0].text='Check composite index' // update existing
  reviewed.annotations.translater.push({id:'tr_c2',targetId:'t1:c1',targetLabel:'ACCOUNTS.id',author:'Bob',text:'Use BIGINT',createdAt:2000})
  reviewed.annotations.noer.push({id:'noer_c1',targetId:'col1',targetLabel:'accounts',author:'Bob',text:'Add shard key',createdAt:2000})
  reviewed.annotations.ra.push({id:'ra_c1',targetId:'r1',targetLabel:'ACCOUNTS',author:'Bob',text:'Filter active only',createdAt:2000})

  // Still passes SHA-256 verification because signed payload was NOT touched!
  const vReviewed=await mod.verifyReviewSnapshot(reviewed)
  assert.equal(vReviewed.ok,true)

  const beforeSchemaSnapshot=JSON.stringify({
    erEntities:originalData.er.model.entities,
    erRels:originalData.er.model.relationships,
    erIsas:originalData.er.model.isas,
    trTables:originalData.translater.tables,
    noerCols:originalData.noer.model.collections,
    raRoot:originalData.ra.model.root
  })

  const merged=mod.importReviewComments(originalData,reviewed)
  assert.equal(merged.added,4)
  assert.equal(merged.updated,1)
  assert.equal(merged.skipped,1) // er_c1 unchanged

  // Re-importing the exact same review package deduplicates cleanly (0 added, 0 updated)
  const mergedAgain=mod.importReviewComments(merged.data,reviewed)
  assert.equal(mergedAgain.added,0)
  assert.equal(mergedAgain.updated,0)

  // Verify ZERO schema mutation across all 4 tools!
  const afterSchemaSnapshot=JSON.stringify({
    erEntities:merged.data.er.model.entities,
    erRels:merged.data.er.model.relationships,
    erIsas:merged.data.er.model.isas,
    trTables:merged.data.translater.tables,
    noerCols:merged.data.noer.model.collections,
    raRoot:merged.data.ra.model.root
  })
  assert.equal(afterSchemaSnapshot,beforeSchemaSnapshot,'Schema must be 100% untouched by importReviewComments')
  assert.equal(merged.data.er.model.annotations.length,2)
  assert.equal(merged.data.translater.annotations.length,2)
  assert.equal(merged.data.translater.annotations[0].text,'Check composite index')
  assert.equal(merged.data.noer.model.annotations.length,1)
  assert.equal(merged.data.ra.model.annotations.length,1)
  console.log('PASS 2: Read-only review snapshot SHA-256 verification, tamper rejection & comment-only merge')
}

/* ==================== 3. Pinned Milestone Retention & Backup Validation ==================== */
{
  const rows=[]
  // 12 pinned milestones (oldest timestamps) + 38 unpinned autosaves (newer timestamps)
  for(let i=0;i<38;i++){
    rows.push({at:10000+i,label:'Auto',manual:false})
  }
  for(let i=0;i<12;i++){
    rows.push({at:100+i,label:`Release ${i+1}`,manual:true,pinned:true,milestone:`v1.${i}`})
  }

  const retained=mod.retainVersions(rows)
  const retainedPinned=retained.filter(r=>r.pinned)
  const retainedUnpinned=retained.filter(r=>!r.pinned)

  assert.equal(retainedPinned.length,12,'All 12 pinned milestones must NEVER be evicted')
  assert.equal(retainedUnpinned.length,mod.MAX_UNPINNED_VERSIONS,'Unpinned versions roll over at 30 slots')
  assert.equal(retained.length,42)
  assert.equal(mod.validateHistoryEntries(retained),true,'Backup validation accepts pinned milestones beyond 30 total')

  // Toggle pin & tag
  const toggled=mod.togglePinVersion(retained,0,{pinned:true,milestone:'Sprint-5-Freeze'})
  assert.equal(toggled[0].pinned,true)
  assert.equal(toggled[0].milestone,'Sprint-5-Freeze')
  const unpinned=mod.togglePinVersion(toggled,0,{pinned:false})
  assert.equal(unpinned[0].pinned,undefined)

  // Validation rejects > 30 unpinned or > 50 pinned or malformed milestone
  assert.equal(mod.validateHistoryEntries(Array.from({length:31},(_,i)=>({at:i,label:'Auto'}))),false)
  assert.equal(mod.validateHistoryEntries(Array.from({length:51},(_,i)=>({at:i,label:'M',pinned:true}))),false)
  assert.equal(mod.validateHistoryEntries([{at:1,label:'M',pinned:'yes'}]),false)
  assert.equal(mod.validateHistoryEntries([{at:1,label:'M',pinned:true,milestone:'x'.repeat(121)}]),false)
  console.log('PASS 3: Pinned milestone rolling retention & backup validation')
}

/* ==================== 4. 4-Editor Annotations & Saved Views ==================== */
{
  assert.deepEqual(mod.normalizeAnnotations(undefined),[])
  assert.deepEqual(mod.normalizeSavedViews(null),[])

  let anns=[]
  const added1=mod.addAnnotation(anns,{targetId:'t1:c1',targetLabel:'USERS.email',author:'Dev',text:'Add unique index',color:'#7c5cff'})
  anns=added1.list
  assert.equal(anns.length,1)
  anns=mod.toggleResolveAnnotation(anns,added1.item.id)
  assert.equal(anns[0].resolved,true)
  anns=mod.updateAnnotation(anns,added1.item.id,{text:'Added unique index'})
  assert.equal(anns[0].text,'Added unique index')

  const merged=mod.mergeAnnotations(anns,[
    {...anns[0]}, // identical -> skipped
    {id:'ann_new',targetId:'t1',targetLabel:'USERS',author:'Reviewer',text:'Looks good',createdAt:3000}
  ])
  assert.equal(merged.added,1)
  assert.equal(merged.skipped,1)
  assert.equal(merged.list.length,2)
  assert.equal(mod.removeAnnotation(merged.list,added1.item.id).length,1)

  let views=[]
  const vAdded=mod.addViewBookmark(views,{name:'Core cluster',view:{x:120.4,y:-45.6,s:0.85},targetId:'col_u'})
  views=vAdded.list
  assert.equal(views.length,1)
  views=mod.renameViewBookmark(views,vAdded.item.id,'Billing cluster')
  assert.equal(views[0].name,'Billing cluster')
  views=mod.removeViewBookmark(views,vAdded.item.id)
  assert.equal(views.length,0)
  console.log('PASS 4: Shared tool annotations & saved view bookmarks')
}

/* ==================== 5. Collab Audit Ledger, Region Ownership & Host Import Approval ==================== */
{
  let fakeNow=1_700_000_000_000
  const ledger=new mod.CollabAuditLedger({now:()=>fakeNow,regionTtlMs:10_000})

  ledger.recordChange('peer_alice_1111','Alice','er','edit','User · attributes')
  ledger.recordChange('peer_alice_1111','Alice','translater','edit','USERS · email')
  ledger.recordChange('peer_bob_222222','Bob','noer','edit','orders · items')

  const contribs=ledger.contributions()
  assert.equal(contribs.length,2)
  assert.equal(contribs[0].peerName,'Alice')
  assert.equal(contribs[0].totalChanges,2)
  assert.equal(contribs[0].byTool.er,1)
  assert.equal(contribs[0].byTool.translater,1)
  assert.equal(contribs[1].peerName,'Bob')
  assert.equal(contribs[1].totalChanges,1)

  // Region ownership & conflict enforcement
  const c1=ledger.claimRegion('peer_alice_1111','translater','t_users','Alice')
  assert.equal(c1.ok,true)
  assert.equal(ledger.ownerOf('translater','t_users')?.ownerPeerId,'peer_alice_1111')

  const c2=ledger.claimRegion('peer_bob_222222','translater','t_users','Bob')
  assert.equal(c2.ok,false,'Bob cannot steal active region lock from Alice')
  assert.equal(c2.owner.ownerPeerId,'peer_alice_1111')

  assert.equal(ledger.releaseRegion('peer_bob_222222','translater','t_users'),false)
  assert.equal(ledger.releaseRegion('peer_alice_1111','translater','t_users'),true)
  assert.equal(ledger.ownerOf('translater','t_users'),null)

  // TTL expiration allows another peer to claim
  ledger.claimRegion('peer_alice_1111','noer','col_orders','Alice',5000)
  fakeNow+=6000
  const c3=ledger.claimRegion('peer_bob_222222','noer','col_orders','Bob')
  assert.equal(c3.ok,true)
  assert.equal(ledger.releasePeerRegions('peer_bob_222222'),1)

  // Host import-approval gate (fail-closed for guests!)
  const guestProposal={proposerPeerId:'peer_bob_222222',proposerName:'Bob',tool:'er',label:'Imported.nkdb',objectCount:12,isHost:false}
  const noApprover=await ledger.requestHostImportApproval(guestProposal,null)
  assert.equal(noApprover.approved,false,'Guest import without host approver MUST be denied')

  const denied=await ledger.requestHostImportApproval(guestProposal,async()=>false)
  assert.equal(denied.approved,false)

  const approved=await ledger.requestHostImportApproval(guestProposal,async(p)=>p.proposerName==='Bob')
  assert.equal(approved.approved,true)

  const hostOk=await mod.requestHostImportApproval({proposerPeerId:'peer_alice_1111',proposerName:'Alice',tool:'er',label:'Host.nkdb',isHost:true})
  assert.equal(hostOk.approved,true)

  // Markdown & JSON audit export
  const auditJson=ledger.exportAuditJson()
  assert.equal(auditJson.format,'nkdb/collab-audit-1')
  assert.ok(auditJson.totalChanges>=6) // 3 edits + 3 recorded import-approval decisions
  const auditMd=ledger.formatAuditMarkdown(t)
  assert.ok(auditMd.includes('# Collaboration Session Audit'))
  assert.ok(auditMd.includes('Alice')&&auditMd.includes('Bob'))
  assert.ok(auditMd.includes('import-approved')&&auditMd.includes('import-denied'))
  console.log('PASS 5: Collab audit ledger, region ownership & host import approval')
}

console.log('ALL TRACK 3 TESTS PASSED')
