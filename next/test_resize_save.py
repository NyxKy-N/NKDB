"""Regression for rapid editor resizes and the first report after a save."""
import os
from playwright.sync_api import sync_playwright

base = os.getenv('TEST_URL', 'http://localhost:4174/').rstrip('/') + '/'
targets = dict(projects='#sort', translater='#trSrc', noer='#noerCanvas',
               ra='#raCanvas', er='#erCanvas', report='#cover')


def settle(p):
    p.evaluate('document.fonts.ready')
    p.wait_for_function('''()=>!document.querySelector('[data-shared-view]') &&
        !window.nkMotion?.count() && document.getAnimations().every(a=>
          a.playState!=='running' || a.effect?.getTiming().iterations===Infinity)''')
    p.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')


def visit(p, route):
    p.goto(base+'#/tools/'+route)
    p.locator(targets[route]).first.wait_for()
    settle(p)


def check(browser, engine):
    p = browser.new_page(viewport=dict(width=1440, height=900), locale='zh-CN',
                         service_workers='block')
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.on('crash', lambda _: errors.append('renderer crashed'))
    p.add_init_script('''localStorage.setItem('nkdb:welcome:4','seen')
      localStorage.setItem('nkdb:workspace-tour:1','done')
      localStorage.setItem('designerdb:v1:lang','zh')''')
    visit(p, 'projects')
    p.evaluate('''async()=>{
      await WS.create('Resize fixture',{},false)
      WS.save('er',{model:{name:'Registration',entities:['Student','Course'].map((name,i)=>({
        id:'e'+i,name,x:500*i,y:50,fks:[],attributes:[{id:'a'+i,name:'id',key:true,type:'int'}]})),
        relationships:[{id:'r',name:'Enrol',x:250,y:150,attributes:[],participants:[0,1].map(
          i=>({id:'p'+i,entityId:'e'+i,role:'',min:i,max:'N'}))}],isas:[]}})
      await WS.saveLocal()
    }''')
    for route in ['translater', 'noer', 'ra', 'er']:
        visit(p, route)
        for w,h in [(1024,768),(1025,768),(390,844),(844,390),(320,620),(1440,900)]:
            p.set_viewport_size(dict(width=w,height=h))
            settle(p)
    for w in [1024,1025,1280,1440]:
        p.set_viewport_size(dict(width=w,height=768))
        settle(p)
        p.reload()
        p.locator('#erCanvas').wait_for()
        settle(p)
    p.locator('#erCanvas > canvas[data-stems]').first.wait_for(state='attached')
    assert p.evaluate('''()=> {
       const layer=document.querySelector('#erCanvas > canvas[data-stems]')
       const copy=document.createElement('canvas')
       copy.width=layer.width
       copy.height=layer.height
       const ctx=copy.getContext('2d')
       ctx.drawImage(layer,0,0)
       return ctx.getImageData(0,0,copy.width,copy.height).data.some(x=>x)
    }'''), 'missing edge pixels'
    p.locator('.tool-bar [data-act=add-entity]').click()
    p.wait_for_function("document.activeElement?.matches('#erTabInsp input')")
    p.keyboard.insert_text('Field Name')
    p.evaluate('document.activeElement.setSelectionRange(2,5)')
    for w in [1280,1025,1024,1025,1440]:
        p.set_viewport_size(dict(width=w,height=768))
        settle(p)
        assert p.evaluate('''()=>{const el=document.activeElement
          return el.value==='Field Name'&&el.selectionStart===2&&el.selectionEnd===5}'''),w
    p.keyboard.press('Tab')
    p.keyboard.press('Control+s')
    nodes = p.locator('#erNodes [data-node]')
    ids = sorted(nodes.evaluate_all('els=>els.map(e=>e.dataset.node)'))
    assert len(set(ids)) == 4 and {'e0', 'e1', 'r'}.issubset(ids), ids
    p.wait_for_function('''()=>!WS.hasUnsaved() && !document.querySelector('.nk-save-aurora')''')
    visit(p, 'report')
    p.locator('#cover').focus()
    p.locator('#jumpPreview').click()
    p.locator('#jumpEdit').click()
    assert p.evaluate("document.activeElement.id==='cover'")
    visit(p, 'er')
    assert sorted(nodes.evaluate_all('els=>els.map(e=>e.dataset.node)')) == ids
    assert 'Field Name' in p.locator('#erOutline').inner_text()
    assert not errors,errors
    print('PASS',engine,browser.version,'resize, edge pixels, selection, save, report, return')
    p.close()


with sync_playwright() as pw:
    with pw.firefox.launch() as browser:
        check(browser, 'Firefox')
    with pw.chromium.launch(channel='chrome') as browser:
        check(browser, 'Chrome')
