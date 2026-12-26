import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import ts from 'typescript'

const js=ts.transpileModule(['field-type','noer-sample','noer-schema'].map(n=>readFileSync(new URL('./'+n+'.ts',import.meta.url),'utf8').replace(/^import .*$/gm,'')).join('\n'),{
  compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}
}).outputText
const mod=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'))
const {
  documentSchema,documentSchemaWithNotes,inferDocuments,safePattern,
  convertRefToEmbed,extractEmbedToCollection,erToNoerDraft
}=mod

/* ---- 1. Baseline JSON Schema 2020-12 & MongoDB $jsonSchema ---- */
const fields=[
  {name:'addresses',type:'array',itemType:'object',children:[{name:'city',type:'string',required:true}]},
  {name:'owner',type:'ref',ref:'people',unique:true},
  {name:'__proto__',type:'integer'}
]
const refs=new Map([['people','objectId']])
const standard=documentSchema(fields,false,refs)
assert.deepEqual(standard.properties.addresses.items.required,['city'])
assert.equal(standard.properties.owner.type,'string')
assert.equal(standard.properties.owner.uniqueItems,undefined)
assert.equal(standard.properties.__proto__.type,'integer')
const mongo=documentSchema(fields,true,refs).$jsonSchema
assert.equal(mongo.properties.owner.bsonType,'objectId')
assert.equal(mongo.properties.__proto__.bsonType,'int')
assert.throws(()=>documentSchema([...fields,...fields],false,refs))
assert.throws(()=>documentSchema(fields,false,new Map()))

/* ---- 2. Extended field constraints, nullable, ReDoS guard, collection notes ---- */
const constrained=[
  {name:'email',type:'string',required:true,unique:true,minLength:5,maxLength:120,format:'email',pattern:'^[a-z0-9._%+-]+@[a-z0-9.-]+$',description:'Primary login email',example:'a@b.io',defaultValue:'none@example.com'},
  {name:'age',type:'integer',nullable:true,minimum:0,maximum:150,exclusiveMinimum:0,exclusiveMaximum:151},
  {name:'status',type:'string',nullable:true,enumValues:['active','paused']},
  {name:'tags',type:'array',itemType:'string',minItems:1,maxItems:10,uniqueItems:true,nullable:true},
  {name:'meta',type:'object',additionalProperties:false,nullable:true,children:[{name:'flag',type:'boolean'}]},
  {name:'author',type:'ref',ref:'people',nullable:true}
]
const stdWithNotes=documentSchemaWithNotes(constrained,false,refs,'users')
const sp=stdWithNotes.schema.properties
assert.equal(sp.email.minLength,5)
assert.equal(sp.email.maxLength,120)
assert.equal(sp.email.format,'email')
assert.equal(sp.email.default,'none@example.com')
assert.deepEqual(sp.email.examples,['a@b.io'])
assert.equal(sp.email.description,'Primary login email')
assert.equal(sp.email.uniqueItems,undefined) // unique index != uniqueItems
assert.deepEqual(sp.age.type,['integer','null'])
assert.equal(sp.age.exclusiveMinimum,0)
assert.equal(sp.age.exclusiveMaximum,151)
assert.deepEqual(sp.status.type,['string','null'])
assert.deepEqual(sp.status.enum,['active','paused',null])
assert.deepEqual(sp.tags.type,['array','null'])
assert.equal(sp.tags.minItems,1)
assert.equal(sp.tags.maxItems,10)
assert.equal(sp.tags.uniqueItems,true)
assert.deepEqual(sp.meta.type,['object','null'])
assert.equal(sp.meta.additionalProperties,false)
assert.deepEqual(sp.author.type,['string','null'])
assert.ok(stdWithNotes.notes.some(n=>n.includes('users.email')&&n.includes('unique index')))
assert.ok(stdWithNotes.notes.some(n=>n.includes('users.author')&&n.includes('Reference integrity')))

const mongoWithNotes=documentSchemaWithNotes(constrained,true,refs,'users')
const mp=mongoWithNotes.schema.$jsonSchema.properties
assert.deepEqual(mp.age.bsonType,['int','null'])
assert.equal(mp.age.minimum,0)
assert.equal(mp.age.exclusiveMinimum,true)
assert.equal(mp.age.maximum,150)
assert.equal(mp.age.exclusiveMaximum,undefined) // maximum=150 is stricter than exclusiveMaximum=151
assert.equal(mp.email.format,undefined) // MongoDB $jsonSchema omits format
assert.equal(mp.email.default,undefined)
assert.equal(mp.email.examples,undefined)
assert.equal(mp.email.description,'Primary login email')
assert.deepEqual(mp.tags.bsonType,['array','null'])
assert.equal(mp.tags.uniqueItems,true)
assert.ok(mongoWithNotes.notes.some(n=>n.includes('format')))

// Invalid bounds & ReDoS pattern rejection
assert.throws(()=>documentSchema([{name:'x',type:'integer',minimum:10,maximum:5}],false,refs),/minimum > maximum/)
assert.throws(()=>documentSchema([{name:'x',type:'string',minLength:8,maxLength:3}],false,refs),/minLength > maxLength/)
assert.throws(()=>documentSchema([{name:'x',type:'array',itemType:'string',minItems:5,maxItems:2}],false,refs),/minItems > maxItems/)
assert.equal(safePattern('^[a-z0-9_-]{3,16}$').ok,true)
assert.equal(safePattern('(a+)+$').ok,false)
assert.equal(safePattern('([a-zA-Z]+)*').ok,false)
assert.equal(safePattern('(a|aa)+').ok,false)
assert.equal(safePattern('(\\w+)\\1').ok,false)
assert.equal(safePattern('a'.repeat(300)).ok,false)
assert.throws(()=>documentSchema([{name:'bad',type:'string',pattern:'(a+)+'}],false,refs),/ReDoS/)

/* ---- 3. JSON sample inference ---- */
let id=0
const uid=k=>k+'_'+(++id)
const inferred=inferDocuments([{a:[{b:{c:true}}],x:1},{a:[],x:'ok',z:1}],()=>String(++id))
assert.equal(inferred.fields[0].children[0].children[0].type,'boolean')
assert.equal(inferred.fields[1].type,'mixed')
assert.ok(inferred.lines.includes('z · integer · 1/2'))
assert.ok(inferred.fields.every(f=>!f.unique&&!f.required))
assert.throws(()=>inferDocuments([1],String))

/* ---- 4. Bidirectional Embed <-> Reference ---- */
const cols=[
  {id:'c_user',name:'users',x:0,y:0,fields:[
    {id:'f_uid',name:'_id',type:'objectId',required:true,unique:true,key:true},
    {id:'f_mail',name:'email',type:'string',required:true,unique:true},
    {id:'f_name',name:'name',type:'string',required:true},
    {id:'f_addr',name:'address',type:'object',children:[
      {id:'ch_city',name:'city',type:'string',required:true},
      {id:'ch_zip',name:'zip',type:'string'}
    ]}
  ]},
  {id:'c_order',name:'orders',x:300,y:0,fields:[
    {id:'f_oid',name:'_id',type:'objectId',required:true,unique:true,key:true},
    {id:'f_ouser',name:'customer',type:'ref',ref:'c_user',required:true},
    {id:'f_self',name:'parentOrder',type:'ref',ref:'c_order'}
  ]},
  {id:'c_rev',name:'reviews',x:600,y:0,fields:[
    {id:'f_rid',name:'_id',type:'objectId',required:true,unique:true,key:true},
    {id:'f_ruser',name:'author',type:'ref',ref:'c_user'}
  ]}
]
const colsBefore=JSON.stringify(cols)

// Ref -> Embed succeeds & detects high duplication risk (users referenced twice)
const embRes=convertRefToEmbed(cols,'c_order','f_ouser',uid)
assert.equal(embRes.ok,true)
assert.equal(JSON.stringify(cols),colsBefore) // pure!
assert.equal(embRes.duplicationRisk,'high')
assert.ok(embRes.warnings.some(w=>w.includes('Duplication risk')))
assert.ok(embRes.warnings.some(w=>w.includes('unique')))
const updatedOrder=embRes.collections.find(c=>c.id==='c_order')
const embeddedCust=updatedOrder.fields.find(f=>f.id==='f_ouser')
assert.equal(embeddedCust.type,'object')
assert.equal(embeddedCust.ref,'')
assert.deepEqual(embeddedCust.children.map(c=>c.name),['email','name','address'])

// Self-ref blocked
const selfBlock=convertRefToEmbed(cols,'c_order','f_self',uid)
assert.equal(selfBlock.ok,false)
assert.equal(selfBlock.cycle,true)

// Indirect cycle A -> B -> A blocked
const cyclicCols=[
  {id:'ca',name:'A',x:0,y:0,fields:[{id:'fa',name:'bRef',type:'ref',ref:'cb'}]},
  {id:'cb',name:'B',x:200,y:0,fields:[{id:'fb',name:'aRef',type:'ref',ref:'ca'}]}
]
const cycleBlock=convertRefToEmbed(cyclicCols,'ca','fa',uid)
assert.equal(cycleBlock.ok,false)
assert.equal(cycleBlock.cycle,true)
assert.deepEqual(cycleBlock.cyclePath,['A','B','A'])

// Extract embedded object -> new collection + ref
const extRes=extractEmbedToCollection(cols,'c_user','f_addr',uid,{collectionName:'addresses'})
assert.equal(extRes.ok,true)
assert.equal(JSON.stringify(cols),colsBefore) // pure!
assert.equal(extRes.newCollection.name,'addresses')
assert.deepEqual(extRes.newCollection.fields.map(f=>f.name),['_id','city','zip'])
const userAfterExt=extRes.collections.find(c=>c.id==='c_user')
const addrRef=userAfterExt.fields.find(f=>f.id==='f_addr')
assert.equal(addrRef.type,'ref')
assert.equal(addrRef.ref,extRes.newCollection.id)
assert.equal(addrRef.children,undefined)

/* ---- 5. ER -> noER Draft Mapping ---- */
const erSample={
  name:'ShopER',
  entities:[
    {id:'e_cust',name:'Customer',weak:false,attributes:[
      {id:'a_cid',name:'cid',type:'INT',key:true,nocard:true},
      {id:'a_addr',name:'address',type:'AUTO',composite:true,children:[
        {id:'a_city',name:'city',type:'VARCHAR(80)',nocard:true}
      ]},
      {id:'a_tags',name:'tags',type:'VARCHAR(30)',multi:true,min:1,max:'5'},
      {id:'a_full',name:'fullLabel',type:'VARCHAR(100)',derived:{expression:'cid',sources:['a_cid'],stored:false}}
    ]},
    {id:'e_vip',name:'VipCustomer',weak:false,attributes:[
      {id:'a_tier',name:'tier',type:'VARCHAR(20)',nocard:true}
    ]},
    {id:'e_ord',name:'Order',weak:false,attributes:[
      {id:'a_oid',name:'oid',type:'INT',key:true,nocard:true},
      {id:'a_tot',name:'total',type:'DECIMAL(10,2)',nocard:true}
    ]},
    {id:'e_line',name:'OrderLine',weak:true,attributes:[
      {id:'a_lno',name:'lineNo',type:'INT',key:true,partial:true,nocard:true},
      {id:'a_qty',name:'qty',type:'INT',nocard:true}
    ]},
    {id:'e_prod',name:'Product',weak:false,attributes:[
      {id:'a_pid',name:'pid',type:'INT',key:true,nocard:true}
    ]}
  ],
  relationships:[
    {id:'r_has',name:'HasLine',attributes:[],participants:[
      {entityId:'e_ord',min:1,max:'N',role:''},
      {entityId:'e_line',min:1,max:'1',role:''}
    ]},
    {id:'r_places',name:'Places',attributes:[],participants:[
      {entityId:'e_cust',min:0,max:'N',role:''},
      {entityId:'e_ord',min:1,max:'1',role:''}
    ]},
    {id:'r_wish',name:'Wishlist',attributes:[{id:'a_added',name:'addedAt',type:'DATE'}],participants:[
      {entityId:'e_cust',min:0,max:'N',role:''},
      {entityId:'e_prod',min:0,max:'N',role:''}
    ]}
  ],
  isas:[
    {id:'isa_1',name:'CustomerISA',parentId:'e_cust',childIds:['e_vip'],totality:'p',exclusivity:'e'}
  ]
}

const draftEmbed=erToNoerDraft(erSample,{
  weakStrategy:'embed',oneToManyStrategy:'ref',manyToManyStrategy:'collection',isaStrategy:'discriminator'
},uid)
const custCol=draftEmbed.model.collections.find(c=>c.name==='Customer')
const ordCol=draftEmbed.model.collections.find(c=>c.name==='Order')
const wishCol=draftEmbed.model.collections.find(c=>c.name==='Wishlist')
assert.ok(custCol&&ordCol&&wishCol)
// Weak entity embedded in Order
assert.equal(draftEmbed.model.collections.some(c=>c.name==='OrderLine'),false)
const lineArr=ordCol.fields.find(f=>f.name==='orderLine')
assert.equal(lineArr.type,'array')
assert.equal(lineArr.itemType,'object')
assert.equal(lineArr.sources[0].id,'e_line')
// Composite -> object, Multivalued -> array with minItems/maxItems, virtual derived skipped
assert.equal(custCol.fields.find(f=>f.name==='address').type,'object')
const tagsF=custCol.fields.find(f=>f.name==='tags')
assert.equal(tagsF.type,'array')
assert.equal(tagsF.minItems,1)
assert.equal(tagsF.maxItems,5)
assert.equal(custCol.fields.some(f=>f.name==='fullLabel'),false)
// ISA discriminator folded VipCustomer into Customer
assert.equal(draftEmbed.model.collections.some(c=>c.name==='VipCustomer'),false)
assert.deepEqual(custCol.fields.find(f=>f.name==='_type').enumValues,['VipCustomer'])
assert.ok(custCol.fields.some(f=>f.name==='tier'&&f.sources[0].id==='a_tier'))
// 1:N ref on Order -> Customer
assert.equal(ordCol.fields.find(f=>f.type==='ref'&&f.ref===custCol.id).required,true)
// M:N junction collection
assert.equal(wishCol.sources[0].id,'r_wish')
assert.equal(wishCol.fields.filter(f=>f.type==='ref').length,2)

// Separate ISA & ref weak entity strategy
const draftSep=erToNoerDraft(erSample,{
  weakStrategy:'ref',oneToManyStrategy:'ref-array',manyToManyStrategy:'ref-array',isaStrategy:'separate'
},uid)
assert.ok(draftSep.model.collections.some(c=>c.name==='VipCustomer'))
assert.ok(draftSep.model.collections.some(c=>c.name==='OrderLine'))
const sepVip=draftSep.model.collections.find(c=>c.name==='VipCustomer')
const sepCust=draftSep.model.collections.find(c=>c.name==='Customer')
assert.ok(sepVip.fields.some(f=>f.type==='ref'&&f.ref===sepCust.id))
assert.ok(sepCust.fields.some(f=>f.type==='array'&&f.itemType==='ref'))

console.log('PASS noER constraints, ReDoS guard, embed<->ref, cycle block, and ER->noER mapping')
