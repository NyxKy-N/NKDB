"""Regression for designER key identity and schema conversion."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(service_workers="block")
    page.goto(os.environ.get("TEST_URL","http://localhost:4174/")+"#/tools/er")
    page.wait_for_selector("#erCanvas")
    result = page.evaluate("""() => {
      const attributes=['sid','tax','mail','region'].map((name,i)=>({name,id:name,type:'AUTO',key:i===0,nocard:true}))
      const candidateKeys=[{id:'a',name:'Email',members:['mail']},{id:'b',name:'Tax',members:['tax','region']}]
      const model={entities:[{id:'student',name:'Student',attributes,candidateKeys,fks:[]}],relationships:[],isas:[]}
      attributes.push({id:'age',name:'age',nocard:true,derived:{stored:false,sources:['sid'],expression:'f(sid)'}})
      const table=window.ERSCHEMA.build(model).tables[0]
      attributes.at(-1).derived.sources=['age']
      candidateKeys.push({id:'c',name:'Duplicate',members:['region','tax']})
      return [table,window.ERSCHEMA.checks(model)]
    }""")
    table, issues = result
    assert [c['name'] for c in table['columns'] if c.get('pk')] == ['sid']
    assert [c['name'] for c in table['columns'] if c.get('uniq')] == ['mail']
    assert not any(c['name']=='age' for c in table['columns'])
    assert any('age' in issue['msg'] and issue['level']=='err' for issue in issues)
    assert table['uniqueGroups'] == [['tax','region']]
    assert any('Duplicate' in issue['msg'] and issue['level']=='err' for issue in issues)
    browser.close()
