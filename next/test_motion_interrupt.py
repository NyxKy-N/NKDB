"""Interrupt transitions without committing visual state or losing a manual save."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    context = browser.new_context(service_workers='block',viewport={'width':1500,'height':920})
    page = context.new_page()
    page.set_default_timeout(12000)
    errors = []
    page.on('pageerror',lambda e: errors.append(str(e)))
    base = os.environ['TEST_URL']
    page.goto(base+'#/tools/er')
    page.wait_for_selector('#erCanvas')
    entity = page.evaluate("""async()=>{
      const frame=()=>new Promise(ok=>requestAnimationFrame(ok))
      nkMotion.configure({mode:'full',speed:.5,disabled:[]})
      const side=document.querySelector('.st-right')
      const collapsed=()=>!!document.querySelector('.rb-collapsed')
      const before=collapsed()
      for(let i=0;i<50;i++){
        side.click()
        if(i%10===0)await frame()
        if(collapsed()===before)throw Error('failed to toggle sidebar')
        side.click()
      }
      if(collapsed()!==before)throw Error('sidebar lost its state')
      const add=document.querySelector('[data-act=add-entity]')
      add.click()
      await frame()
      DDB.ui.toast('Test motion','info',1200)
      const pending=WS.manualSave('interrupt')
      for(const lang of ['it','zh','en']){
        DDB_I18N.setLang(lang)
        WS.set('prefs',{dark:lang==='it',contrast:lang==='zh'})
        WS.prefs()
        await frame()
      }
      if(!await pending)throw Error('manual save failed')
      const saved=(await WS.pack()).history.find(row=>row.label==='interrupt')
      const nodes=saved.obj.data.er.model.entities
      if(nodes.length!==1)throw Error('bad checkpoint')
      return nodes[0].id
    }""")
    page.set_viewport_size({'width':830,'height':700})
    session = context.new_cdp_session(page)
    session.send('Page.setWebLifecycleState',{'state':'frozen'})
    session.send('Page.setWebLifecycleState',{'state':'active'})
    page.bring_to_front()
    page.set_viewport_size({'width':1500,'height':920})
    page.evaluate("""()=>{
      DDB.ui.toast('Leaving','info',900)
      nkMotion.configure({mode:'off',speed:1,disabled:[]})
      if(nkMotion.count())throw Error('animations survived off')
      nkMotion.configure({mode:'full',speed:1,disabled:[]})
      DDB.ui.toast('Close','info',900)
    }""")
    page.close()
    page = context.new_page()
    page.goto(base+'#/tools/er')
    page.wait_for_selector('#erNodes [data-node]')
    assert page.evaluate("""async id=>{
      const project=await WS.pack()
      const nodes=project.data.er.model.entities
      return nodes.length===1 && nodes[0].id===id && project.history.filter(v=>v.label==='interrupt').length===1
    }""",entity)
    assert not errors,errors
    browser.close()
    print('PASS 50 sidebar reversals, manual save, locale, theme, freeze, resize and reopen')
