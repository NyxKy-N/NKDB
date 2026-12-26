"""Compare the v4 serializers to the static distribution on shared fixtures."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
def functions(tool, first, last):
    data = (root/'assets/js'/(tool+'.js')).read_text(encoding='utf-8')
    return data[data.index('function '+first+'('):data.index('function '+last+'(')]

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    page = browser.new_page(service_workers='block')
    page.goto(os.environ['TEST_URL']+'#/tools/translater')
    page.wait_for_selector('.tr-table-name')
    page.evaluate('()=>{'+functions('translater','safeFileBase','mount')+
                  functions('er','schemaGroupKey','sendToTranslater')+"""
    const columns=[
      {name:'School',type:'INT',pk:true,fk:{table:'School 集合',column:'school',group:'g'}},
      {name:'Code',pk:true,fk:{table:'School 集合',column:'code',group:'g'}},
      {name:'城市',nn:true,uniq:true},
      {name:'Owner',fk:{table:'User',column:'id'}},
      {name:'Manager',fk:{table:'User',column:'manager'}}
    ]
    for(let i=0;i<=columns.length;i++){
      const table={name:'Class 测试',columns:columns.slice(0,i),uniqueGroups:[['城市','Owner']]}
      const schema={tables:[table]}
      const tables=[{name:table.name,attrs:table.columns.map(c=>({name:c.name,pk:c.pk,fk:!!c.fk,_fk:c.fk,
         _nn:c.nn,_uniq:c.uniq,_type:c.type})),_uniqueGroups:table.uniqueGroups}]
      for(const [name,fn] of Object.entries({schemaTextOf,schemaSqlOf,textOf,markdownOf,ddlOf})){
        const args=name.startsWith('schema')?[schema]:[tables,'School 学校']
        const old=fn(...args),next=nkSchemaExport[name](...args)
        // v4 rejects invalid SQL instead of emitting missing FK targets or empty tables.
        // For all text output retain exact comparison except the three specified fixes.
        let expected=old
        if(name==='schemaSqlOf'||name==='ddlOf'){
          const missing=cols=>'-- ERROR: Class 测试 ('+cols+') — FK target missing or ambiguous'
          expected=i===0?'-- ERROR: A named table has no columns':[
            missing(i===1?'School':'School, Code'),i>=4&&missing('Owner'),i>=5&&missing('Manager'),
            i<4&&'-- ERROR: Invalid UNIQUE: Class 测试'
          ].filter(Boolean).join('\\n')
        }else{
          if(i===5)expected=expected.replaceAll('(Owner, Manager)(FK)','Owner(FK), Manager(FK)')
            .replaceAll('(Owner, Manager)<sup>FK</sup>','Owner<sup>FK</sup>, Manager<sup>FK</sup>')
            .replace('Class 测试 (Owner, Manager) -> USER (id, manager)','Class 测试.Owner -> User.id\\n  Class 测试.Manager -> User.manager')
            .replace('`Class 测试 (Owner, Manager)` -> `USER (id, manager)`','`Class 测试.Owner` -> `User.id`\\n- `Class 测试.Manager` -> `User.manager`')
          expected=expected.replaceAll('SCHOOL_','School 集合').replaceAll('USER.','User.')
          if(name==='markdownOf')expected=expected.replace(/^-( .*)$/gm,line=>line.replaceAll('`','```'))
        }
        if(expected!==next)throw Error(name+' mismatch at '+i+' '+expected+' vs '+next)
      }
    }
    }""")
    browser.close()
    print('PASS 30 serializer comparisons with composite keys and multilingual names')
