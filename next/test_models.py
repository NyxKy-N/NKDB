"""Regression cases for legacy imports and graph mutations in the 4.0 runtime."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(service_workers="block")
    page.goto(os.environ["TEST_URL"] + "#/tools/er")
    page.wait_for_selector("#erCanvas", timeout=10000)
    page.evaluate("""() => {
      const check=(v,m)=>{if(!v)throw Error(m)}
      const itemsArray=[
        {__type:'Attribute',_id:3,_parentId:2,_name:'Street',_cardinality:'(1,N)'},
        {__type:'Attribute',_id:2,_parentId:1,_name:'Address'},
        {__type:'Entity',_id:1,_name:'Office',_x:120,_y:230,_weak:true}
      ]
      const input={data:{er:{model:{itemsArray}}}},before=JSON.stringify(input)
      const imported=DDB_ER_IMPORT(input).entities[0],field=imported.attributes[0]
      check(imported.weak&&imported.x===120&&imported.y===230,'legacy entity metadata')
      check(field.composite&&field.children[0].multi&&field.children[0].min===1,'out of order fields')
      check(JSON.stringify(input)===before,'mutated legacy input')
      let rejected=false
      try{DDB_ER_IMPORT({itemsArray:[...itemsArray,itemsArray[2]]})}catch{rejected=true}
      check(rejected,'duplicate legacy entity silently replaced')
      const links=Array.from({length:110},(_,i)=>({childIds:[String(i)],parentId:String(i+1)}))
      links.unshift({parentId:'other',childIds:['0']})
      check(nkMutations.cycle(links,'110','0'),'multi-parent deep cycle')
      check(!nkMutations.cycle(links,'0','110'),'false cycle')
      const graph=nkModels.er({entities:[{id:'one'},{id:'two',attributes:[{id:'a',children:[{id:'c',min:1}]}]}],
        locked:[{id:'one'}],relationships:[{id:'spare',participants:[]},
          {id:'linked',participants:[{entityId:'one'}]}]},()=>crypto.randomUUID())
      nkMutations.remove(graph,'entity','one')
      check(!graph.locked.length&&graph.relationships.length===1&&graph.relationships[0].id==='spare','unrelated deletion')
      const attr=graph.entities[0].attributes[0]
      check(attr.x===null&&attr.children[0].min===1,'legacy attribute')
      nkFields.editAttribute(graph,'entity','two','a','c',false,'')
      check(!attr.composite&&attr.children.length===0,'remove last subattribute')
      check(!document.querySelector('script[src*="/board.js"]'),'old board loaded')
    }""")
    browser.close()
    print("PASS deep ISA, unrelated relations, legacy child cardinality and board runtime")
