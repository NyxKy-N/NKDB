import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {fileURLToPath} from 'node:url'

process.chdir(fileURLToPath(new URL('.',import.meta.url)))

const bundle=await build({
  stdin:{
    contents:[
      "export * from './codegen-export.ts'",
      "export * from './diagram-import.ts'",
      "export * from './vector-export.ts'",
      "export * from './physical-design.ts'",
      "export * from './report.ts'",
      "export {formatAlgebra} from './algebra-text.ts'"
    ].join('\n'),
    resolveDir:process.cwd()
  },
  bundle:true,
  format:'esm',
  write:false,
  define:{__EXAM__:'false'}
})

const mod=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
const {
  CODEGEN_TARGETS,
  exportCode,
  parseDbml,
  parseMermaidEr,
  detectDiagramFormat,
  diagramText,
  exportRaSvg,
  exportTranslaterSvg,
  exportErNotationSvg,
  buildLatexReport,
  normalizeSectionOrder,
  formatAlgebra
}=mod

let seq=0
const uid=(k)=>k+(++seq)

/* ============================================================================
 * 1. Codegen Export: All 10 Targets (Relational Tables + noER Collections)
 * ========================================================================== */

assert.equal(CODEGEN_TARGETS.length,10,'Expected 10 codegen targets')
const targetIds=CODEGEN_TARGETS.map(x=>x.id)
for(const id of ['prisma','typescript','zod','drizzle','sqlalchemy','jpa','openapi','plantuml','dot','drawio']){
  assert.ok(targetIds.includes(id),`Missing codegen target metadata: ${id}`)
}

const sampleTables=[
  {
    id:'t_users',
    name:'users',
    _comment:'Registered accounts',
    attrs:[
      {id:'c_uid',name:'id',pk:true,fk:false,_type:'INT',_nn:true,_auto:true},
      {id:'c_email',name:'email',pk:false,fk:false,_type:'VARCHAR(255)',_nn:true,_uniq:true,_comment:'Login email'},
      {id:'c_bio',name:'bio',pk:false,fk:false,_type:'TEXT',_nn:false},
      {id:'c_created',name:'created_at',pk:false,fk:false,_type:'TIMESTAMP',_nn:true,_default:'CURRENT_TIMESTAMP'}
    ],
    _indexes:[{name:'idx_users_created',columns:['created_at'],unique:false}],
    _uniqueGroups:[]
  },
  {
    id:'t_orders',
    name:'orders',
    attrs:[
      {id:'c_oid',name:'order_id',pk:true,fk:false,_type:'BIGINT',_nn:true,_auto:true},
      {id:'c_ouid',name:'user_id',pk:false,fk:true,_type:'INT',_nn:true,_fk:{table:'users',column:'id',tableId:'t_users',columnId:'c_uid',onDelete:'CASCADE'}},
      {id:'c_total',name:'total_amount',pk:false,fk:false,_type:'DECIMAL(10,2)',_nn:true},
      {id:'c_uuid',name:'external_ref',pk:false,fk:false,_type:'UUID',_nn:false}
    ],
    _uniqueGroups:[['user_id','external_ref']],
    _indexes:[]
  },
  {
    id:'t_items',
    name:'order_items',
    attrs:[
      {id:'c_io',name:'order_id',pk:true,fk:true,_type:'BIGINT',_nn:true,_fk:{table:'orders',column:'order_id',tableId:'t_orders',columnId:'c_oid',onDelete:'CASCADE'}},
      {id:'c_is',name:'sku',pk:true,fk:false,_type:'VARCHAR(64)',_nn:true},
      {id:'c_iq',name:'qty',pk:false,fk:false,_type:'INT',_nn:true}
    ]
  }
]

const sampleCollections=[
  {
    id:'col_users',
    name:'users',
    x:40,y:40,
    fields:[
      {id:'f1',name:'_id',type:'objectId',key:true,required:true},
      {id:'f2',name:'email',type:'string',required:true,unique:true,format:'email',minLength:5,maxLength:120,description:'User email'},
      {id:'f3',name:'website',type:'string',required:false,nullable:true,format:'url'},
      {id:'f4',name:'externalId',type:'string',required:true,format:'uuid'},
      {id:'f5',name:'handle',type:'string',required:true,pattern:'^[a-z0-9_]+$'},
      {id:'f6',name:'role',type:'string',required:true,enumValues:['student','teacher','admin']},
      {id:'f7',name:'age',type:'integer',required:false,minimum:13,maximum:120},
      {id:'f8',name:'profile',type:'object',required:false,children:[
        {id:'f8a',name:'city',type:'string',required:true},
        {id:'f8b',name:'tags',type:'array',itemType:'string',minItems:1,maxItems:10}
      ]}
    ],
    indexes:[{id:'ix1',name:'idx_email',kind:'single',keys:[{field:'email',order:1}],unique:true}]
  },
  {
    id:'col_events',
    name:'events',
    x:380,y:40,
    discriminator:'kind',
    fields:[
      {id:'e1',name:'_id',type:'objectId',key:true,required:true},
      {id:'e2',name:'actorId',type:'ref',ref:'col_users',required:true},
      {id:'e3',name:'kind',type:'string',required:true}
    ],
    variants:[
      {id:'v1',value:'login',fields:[{id:'vf1',name:'ip',type:'string',required:true}]},
      {id:'v2',value:'purchase',fields:[{id:'vf2',name:'amount',type:'number',required:true,minimum:0}]}
    ]
  }
]

// 1a. Prisma (Tables + MongoDB Collections)
const prismaPg=exportCode({tables:sampleTables,name:'Shop'},'prisma',{dialect:'PostgreSQL'})
assert.match(prismaPg,/provider = "postgresql"/)
assert.match(prismaPg,/model Users \{/)
assert.match(prismaPg,/@id @default\(autoincrement\(\)\)/)
assert.match(prismaPg,/@relation\(fields: \[userId\], references: \[id\], onDelete: Cascade\)/)
assert.match(prismaPg,/@@id\(\[orderId, sku\]\)/)
assert.match(prismaPg,/@@unique\(\[userId, externalRef\]\)/)
assert.match(prismaPg,/@@index\(\[createdAt\]\)/)

const prismaMysql=exportCode({tables:sampleTables},'prisma',{dialect:'MySQL'})
assert.match(prismaMysql,/provider = "mysql"/)

const prismaMongo=exportCode({collections:sampleCollections,name:'Docs'},'prisma')
assert.match(prismaMongo,/provider = "mongodb"/)
assert.match(prismaMongo,/@db\.ObjectId/)
assert.match(prismaMongo,/type UsersProfile \{/)

// 1b. TypeScript Interfaces (Tables + Collections)
const tsTables=exportCode({tables:sampleTables},'typescript')
assert.match(tsTables,/export interface Users \{/)
assert.match(tsTables,/bio: string \| null;/)
assert.match(tsTables,/\/\*\* Login email \*\//)

const tsCols=exportCode({collections:sampleCollections},'typescript')
assert.match(tsCols,/export interface Users \{/)
assert.match(tsCols,/role: "student" \| "teacher" \| "admin";/)
assert.match(tsCols,/website\?: string \| null;/)
assert.match(tsCols,/export type Events = EventsLogin \| EventsPurchase;/)

// 1c. Zod Schemas (Tables + Collections with all validators & discriminatedUnion)
const zodTables=exportCode({tables:sampleTables},'zod')
assert.match(zodTables,/export const UsersSchema = z\.object\(/)
assert.match(zodTables,/z\.string\(\)\.max\(255\)/)
assert.match(zodTables,/z\.string\(\)\.uuid\(\)\.nullable\(\)\.optional\(\)/)

const zodCols=exportCode({collections:sampleCollections},'zod')
assert.match(zodCols,/\.min\(5\)\.max\(120\)\.email\(\)/)
assert.match(zodCols,/\.url\(\)\.nullable\(\)\.optional\(\)/)
assert.match(zodCols,/\.uuid\(\)/)
assert.match(zodCols,/\.regex\(new RegExp\("\^\[a-z0-9_\]\+\$"\)\)/)
assert.match(zodCols,/z\.enum\(\["student", "teacher", "admin"\]\)/)
assert.match(zodCols,/z\.discriminatedUnion\("kind", \[/)

// 1d. Drizzle ORM (pg / mysql / sqlite)
const drizzlePg=exportCode({tables:sampleTables},'drizzle',{dialect:'PostgreSQL'})
assert.match(drizzlePg,/drizzle-orm\/pg-core/)
assert.match(drizzlePg,/pgTable\("users"/)
assert.match(drizzlePg,/\.references\(\(\) => users\.id, \{ onDelete: 'cascade' \}\)/)
assert.match(drizzlePg,/primaryKey\(\{ columns: \[table\.orderId, table\.sku\] \}\)/)
assert.match(drizzlePg,/uniqueIndex\(/)
assert.match(drizzlePg,/index\("idx_users_created"\)/)

const drizzleMysql=exportCode({tables:sampleTables},'drizzle',{dialect:'MySQL'})
assert.match(drizzleMysql,/drizzle-orm\/mysql-core/)
assert.match(drizzleMysql,/mysqlTable\(/)

const drizzleSqlite=exportCode({tables:sampleTables},'drizzle',{dialect:'SQLite'})
assert.match(drizzleSqlite,/drizzle-orm\/sqlite-core/)
assert.match(drizzleSqlite,/sqliteTable\(/)

// 1e. Python SQLAlchemy 2.0
const sa=exportCode({tables:sampleTables},'sqlalchemy')
assert.match(sa,/class Base\(DeclarativeBase\):/)
assert.match(sa,/Mapped\[Optional\[str\]\]/)
assert.match(sa,/mapped_column\(/)
assert.match(sa,/ForeignKey\("users\.id", ondelete="CASCADE"\)/)
assert.match(sa,/UniqueConstraint\("user_id", "external_ref"\)/)
assert.match(sa,/Index\("idx_users_created", "created_at"\)/)

// 1f. Java JPA
const jpa=exportCode({tables:sampleTables},'jpa')
assert.match(jpa,/@Entity/)
assert.match(jpa,/@Table\(name = "orders", uniqueConstraints = \{@UniqueConstraint\(columnNames = \{"user_id", "external_ref"\}\)\}\)/)
assert.match(jpa,/@Id/)
assert.match(jpa,/@GeneratedValue\(strategy = GenerationType\.IDENTITY\)/)
assert.match(jpa,/@ManyToOne/)
assert.match(jpa,/@JoinColumn\(name = "user_id", referencedColumnName = "id", nullable = false\)/)

// 1g. OpenAPI 3.1 JSON (Tables + Collections)
const oaTables=JSON.parse(exportCode({tables:sampleTables,name:'Shop API'},'openapi'))
assert.equal(oaTables.openapi,'3.1.0')
assert.equal(oaTables.components.schemas.Users.type,'object')
assert.ok(oaTables.components.schemas.Orders['x-foreign-keys'].length===1)

const oaCols=JSON.parse(exportCode({collections:sampleCollections,name:'Doc API'},'openapi'))
assert.equal(oaCols.openapi,'3.1.0')
assert.equal(oaCols.components.schemas.Events.discriminator.propertyName,'kind')
assert.equal(oaCols.components.schemas.Events.oneOf.length,2)

// 1h. PlantUML (Tables + Collections)
const pumlTables=exportCode({tables:sampleTables},'plantuml')
assert.match(pumlTables,/@startuml/)
assert.match(pumlTables,/entity "users"/)
assert.match(pumlTables,/users \|\|--o\{ orders/)
assert.match(pumlTables,/@enduml/)
const pumlCols=exportCode({collections:sampleCollections},'plantuml')
assert.match(pumlCols,/users \|\|--o\{ events : "actorId"/)

// 1i. Graphviz DOT (Tables + Collections)
const dotTables=exportCode({tables:sampleTables,name:'Shop'},'dot')
assert.match(dotTables,/digraph "Shop"/)
assert.match(dotTables,/orders:c1 -> users:c0/)
const dotCols=exportCode({collections:sampleCollections,name:'Docs'},'dot')
assert.match(dotCols,/events -> users/)

// 1j. Draw.io (.drawio mxGraph XML)
const drawioTables=exportCode({tables:sampleTables,name:'Shop'},'drawio')
assert.match(drawioTables,/<mxfile host="NKDB"/)
assert.match(drawioTables,/<mxGraphModel/)
assert.match(drawioTables,/edge="1"/)
assert.match(drawioTables,/value="users"/)
const drawioCols=exportCode({collections:sampleCollections,name:'Docs'},'drawio')
assert.match(drawioCols,/value="events"/)
assert.match(drawioCols,/edge="1"/)

console.log('PASS all 10 codegen targets (tables + collections)')

/* ============================================================================
 * 2. DBML & Mermaid ER Parsing + Unicode / Space Round-Trip via diagramText()
 * ========================================================================== */

// 2a. Standard ASCII output of diagramText stays identical
const asciiTables=[
  {id:'t1',name:'Users',attrs:[{id:'a1',name:'id',pk:true,fk:false,_type:'INT',_nn:true}]},
  {id:'t2',name:'Orders',attrs:[
    {id:'a2',name:'id',pk:true,fk:false,_type:'INT',_nn:true},
    {id:'a3',name:'user_id',pk:false,fk:true,_type:'INT',_nn:true,_fk:{table:'Users',column:'id',tableId:'t1',columnId:'a1'}}
  ]}
]
const asciiDbml=diagramText(asciiTables,false)
assert.match(asciiDbml,/^Table Users \{/)
assert.match(asciiDbml,/Ref: Orders\.user_id > Users\.id/)
const asciiMermaid=diagramText(asciiTables,true)
assert.match(asciiMermaid,/^erDiagram\nUsers \{/)
assert.match(asciiMermaid,/Users \|\|--o\{ Orders : user_id/)

// 2b. Unicode (Chinese + Italian accented) and space-containing identifiers do NOT throw!
const unicodeTables=[
  {id:'u1',name:'学生',attrs:[
    {id:'ua1',name:'学号',pk:true,fk:false,_type:'INT',_nn:true},
    {id:'ua2',name:'Città',pk:false,fk:false,_type:'VARCHAR(64)',_nn:true}
  ]},
  {id:'u2',name:'Order Items',attrs:[
    {id:'ua3',name:'item id',pk:true,fk:false,_type:'INT',_nn:true},
    {id:'ua4',name:'学生 编号',pk:false,fk:true,_type:'INT',_nn:true,_fk:{table:'学生',column:'学号',tableId:'u1',columnId:'ua1'}}
  ]}
]
const uniDbml=diagramText(unicodeTables,false)
assert.match(uniDbml,/Table "学生" \{/)
assert.match(uniDbml,/Table "Order Items" \{/)
assert.match(uniDbml,/Ref: "Order Items"\."学生 编号" > "学生"\."学号"/)

// Round-trip DBML with Unicode & spaces!
const rtDbml=parseDbml(uniDbml,uid)
assert.equal(rtDbml.tables.length,2)
assert.equal(rtDbml.tables[0].name,'学生')
assert.equal(rtDbml.tables[0].attrs[0].name,'学号')
assert.equal(rtDbml.tables[0].attrs[1].name,'Città')
assert.equal(rtDbml.tables[1].name,'Order Items')
assert.equal(rtDbml.tables[1].attrs[1].name,'学生 编号')
assert.equal(rtDbml.tables[1].attrs[1].fk,true)
assert.equal(rtDbml.tables[1].attrs[1]._fk.table,'学生')
assert.equal(rtDbml.tables[1].attrs[1]._fk.column,'学号')

// Round-trip Mermaid ER with Unicode & spaces!
const uniMermaid=diagramText(unicodeTables,true)
assert.match(uniMermaid,/"学生" \{/)
assert.match(uniMermaid,/"Order Items" \{/)
const rtMermaid=parseMermaidEr(uniMermaid,uid)
assert.equal(rtMermaid.tables.length,2)
assert.equal(rtMermaid.tables[0].name,'学生')
assert.equal(rtMermaid.tables[1].name,'Order Items')
assert.ok(rtMermaid.tables[1].attrs.some(a=>a.fk&&a._fk?.table==='学生'&&a._fk?.column==='学号'))

// 2c. Full DBML features: indexes, composite PK, composite Ref, inline ref, note, default, increment
const richDbml=`
// Rich DBML sample
Table accounts {
  id int [pk, increment, not null]
  email varchar(255) [unique, not null, note: 'Primary email']
  status varchar(32) [default: 'active']
  indexes {
    (email, status) [unique, name: 'idx_acc_email_status']
  }
}

Table "Line Items" {
  order_id int [not null]
  line_no int [not null]
  account_id int [ref: > accounts.id]
  indexes {
    (order_id, line_no) [pk]
  }
}

Table shipments {
  order_id int [not null]
  line_no int [not null]
}

Ref fk_ship_line: shipments.(order_id, line_no) > "Line Items".(order_id, line_no) [delete: cascade]
`
assert.equal(detectDiagramFormat(richDbml),'dbml')
const parsedDbml=parseDbml(richDbml,uid)
assert.equal(parsedDbml.tables.length,3)
const acc=parsedDbml.tables[0]
assert.equal(acc.attrs[0]._auto,true)
assert.equal(acc.attrs[1]._uniq,true)
assert.equal(acc.attrs[1]._comment,'Primary email')
assert.equal(acc.attrs[2]._default,"'active'")
assert.equal(acc._indexes.length,1)
const lineItems=parsedDbml.tables[1]
assert.equal(lineItems.name,'Line Items')
assert.equal(lineItems.attrs[0].pk,true)
assert.equal(lineItems.attrs[1].pk,true)
assert.equal(lineItems.attrs[2].fk,true)
assert.equal(lineItems.attrs[2]._fk.table,'accounts')
const shipments=parsedDbml.tables[2]
assert.equal(shipments.foreignKeys.length,1)
assert.deepEqual(shipments.foreignKeys[0].columns,['order_id','line_no'])
assert.equal(shipments.foreignKeys[0].refTable,'Line Items')
assert.equal(shipments.foreignKeys[0].onDelete,'CASCADE')

// 2d. Full Mermaid ER features: comments, PK/FK/UK, cardinality FK auto-wiring
const richMermaid=`
erDiagram
  CUSTOMER {
    int id PK "Primary identifier"
    string email UK "Contact email"
  }
  INVOICE {
    int id PK
    int customer_id FK
    decimal total
  }
  CUSTOMER ||--o{ INVOICE : customer_id
`
assert.equal(detectDiagramFormat(richMermaid),'mermaid')
const parsedMmd=parseMermaidEr(richMermaid,uid)
assert.equal(parsedMmd.tables.length,2)
assert.equal(parsedMmd.tables[0].attrs[0]._comment,'Primary identifier')
assert.equal(parsedMmd.tables[0].attrs[1]._uniq,true)
const invCustCol=parsedMmd.tables[1].attrs.find(a=>a.name==='customer_id')
assert.ok(invCustCol&&invCustCol.fk&&invCustCol._fk.table==='CUSTOMER'&&invCustCol._fk.column==='id')

console.log('PASS DBML & Mermaid ER parser + Unicode/space round-trip')

/* ============================================================================
 * 3. All 5 Standalone SVG Exporters (RA, translatER, Crow's Foot, Chen, UML)
 * ========================================================================== */

const raRoot={
  id:'n1',kind:'project',name:'',cols:'sname, dept',pred:'',map:'',cond:'',groupBy:'',aggs:'',
  children:[{
    id:'n2',kind:'select',name:'',cols:'',pred:'Enrolls.score > 90',map:'',cond:'',groupBy:'',aggs:'',
    children:[{
      id:'n3',kind:'join',name:'',cols:'',pred:'',map:'',cond:'Student.sid = Enrolls.sid',groupBy:'',aggs:'',
      children:[
        {id:'n4',kind:'relation',name:'Student',cols:'sid, sname, dept',pred:'',map:'',cond:'',groupBy:'',aggs:'',children:[]},
        {id:'n5',kind:'relation',name:'Enrolls',cols:'sid, cid, score',pred:'',map:'',cond:'',groupBy:'',aggs:'',children:[]}
      ]
    }]
  }]
}

const raSvg=exportRaSvg(raRoot,'University Query')
assert.match(raSvg,/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
assert.match(raSvg,/viewBox="/)
assert.match(raSvg,/University Query/)
assert.match(raSvg,/Student/)
assert.match(raSvg,/Enrolls\.score &gt; 90/)
assert.match(raSvg,/class="ra-edge"/)
assert.match(raSvg,/class="chip-bg"/)

const trSvg=exportTranslaterSvg(sampleTables,'Shop Schema')
assert.match(trSvg,/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
assert.match(trSvg,/Shop Schema/)
assert.match(trSvg,/tr-fk-arrow/)
assert.match(trSvg,/class="fk-edge"/)
assert.match(trSvg,/>PK</)
assert.match(trSvg,/>FK</)
assert.match(trSvg,/>UQ</)

const erModel={
  version:1,
  name:'University ER',
  locked:[],
  entities:[
    {id:'e_person',name:'Person',type:'entity',weak:false,x:320,y:40,fks:[],attributes:[
      {id:'a1',name:'id',type:'INT',key:true,multi:false,nocard:true},
      {id:'a2',name:'full_name',type:'VARCHAR(64)',multi:false,nocard:true,derived:{expression:'first + last',sources:[],stored:false}},
      {id:'a3',name:'phones',type:'VARCHAR(32)',multi:true,nocard:false,min:0,max:'N'}
    ],candidateKeys:[{id:'ck1',name:'AK_Email',members:['a2']}]},
    {id:'e_student',name:'Student',type:'entity',weak:false,x:140,y:260,fks:[],attributes:[
      {id:'a4',name:'major',type:'VARCHAR(64)',multi:false,nocard:true}
    ]},
    {id:'e_course',name:'Course',type:'entity',weak:false,x:540,y:260,fks:[],attributes:[
      {id:'a5',name:'cid',type:'INT',key:true,multi:false,nocard:true},
      {id:'a6',name:'title',type:'VARCHAR(128)',multi:false,nocard:true}
    ]}
  ],
  relationships:[
    {id:'r_enrolls',name:'Enrolls',type:'relationship',x:340,y:340,
      attributes:[{id:'ra1',name:'grade',type:'DECIMAL(4,2)',multi:false,nocard:true}],
      participants:[
        {id:'p1',entityId:'e_student',min:0,max:'N',role:'',bendX:0,bendY:0},
        {id:'p2',entityId:'e_course',min:1,max:'N',role:'',bendX:0,bendY:0}
      ]}
  ],
  isas:[
    {id:'isa1',type:'isa',name:'ISA',x:240,y:160,parentId:'e_person',childIds:['e_student'],totality:'t',exclusivity:'e'}
  ]
}

const cfSvg=exportErNotationSvg(erModel,'crowsfoot')
assert.match(cfSvg,/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
assert.match(cfSvg,/class="cf-mark"/)
assert.match(cfSvg,/class="cf-zero"/)
assert.match(cfSvg,/Person/)
assert.match(cfSvg,/Enrolls/)

const chenSvg=exportErNotationSvg(erModel,'chen')
assert.match(chenSvg,/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
assert.match(chenSvg,/class="chen-rel"/)
assert.match(chenSvg,/class="chen-oval derived"/)
assert.match(chenSvg,/class="chen-oval-inner"/)
assert.match(chenSvg,/class="chen-isa"/)

const umlSvg=exportErNotationSvg(erModel,'uml')
assert.match(umlSvg,/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
assert.match(umlSvg,/class="uml-class"/)
assert.match(umlSvg,/class="uml-gen-tri"/)
assert.match(umlSvg,/\{complete, disjoint\}/)
assert.match(umlSvg,/0\.\.\*/)
assert.match(umlSvg,/1\.\.\*/)
assert.match(umlSvg,/class="uml-assoc-class"/)

console.log('PASS all 5 standalone SVG exporters (RA, translatER, Crow\'s Foot, Chen, UML)')

/* ============================================================================
 * 4. LaTeX Report Generation + Cover Metadata + Section Ordering
 * ========================================================================== */

assert.deepEqual(normalizeSectionOrder(['ra','er','invalid']),['ra','er','isa','relational','noer','checks'])

const raLatex=formatAlgebra(raRoot,'latex')
const latexDoc=buildLatexReport({
  model:erModel,
  meta:{
    title:'University DB & Spec #1',
    author:'Ada Lovelace',
    organization:'CS101_Database',
    version:'2.1',
    notes:'Covers 100% of requirements & constraints.',
    manualNotes:'Use B-tree index on Enrolls(cid).'
  },
  sections:{er:true,isa:true,relational:true,noer:true,ra:true,checks:true},
  sectionOrder:['ra','er','relational','noer','isa','checks'],
  extras:{
    tables:sampleTables,
    sql:'CREATE TABLE users (id INT PRIMARY KEY);',
    noerCollections:[{name:'users',fields:[{path:'_id',type:'objectId',flags:'PK, REQ',constraints:'--'}]}],
    raLatex,
    raOutputCols:['sname','dept'],
    checks:['[designER] OK']
  }
})

assert.match(latexDoc,/\\documentclass\[11pt,a4paper\]\{article\}/)
assert.match(latexDoc,/\\title\{University DB \\& Spec \\#1/)
assert.match(latexDoc,/Version 2\.1/)
assert.match(latexDoc,/Ada Lovelace/)
assert.match(latexDoc,/CS101\\_Database/)
assert.match(latexDoc,/\\begin\{lstlisting\}\[language=SQL\]/)
assert.match(latexDoc,/CREATE TABLE users \(id INT PRIMARY KEY\);/)
assert.match(latexDoc,/\\\[\n.*\\pi/)
assert.match(latexDoc,/Manual Notes \\& Conclusions/)
assert.match(latexDoc,/\\end\{document\}/)
// Verify custom section ordering: RA appears before ER!
assert.ok(latexDoc.indexOf('Relational Algebra (designQT)')<latexDoc.indexOf('Conceptual ER Model (designER)'))

console.log('PASS LaTeX report generation, escaping, cover metadata & section ordering')
