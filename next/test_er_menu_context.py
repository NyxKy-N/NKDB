"""Use real ER menu commands on a synthetic model, including short touch viewports."""
import os
from playwright.sync_api import sync_playwright, expect


def settled(p):
    p.wait_for_function("""()=>!document.querySelector('[data-shared-view]')&&!window.nkMotion?.count()
        &&document.getAnimations().every(a=>a.playState!=='running'||a.effect.getTiming().iterations===Infinity)""")
    p.evaluate("()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")


def exercise(browser, touch):
    p=browser.new_page(viewport=dict(width=844 if touch else 1440,height=390 if touch else 900),
                       service_workers='block',has_touch=touch)
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.set_default_timeout(10000)
    p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
        localStorage.setItem('nkdb:workspace-tour:1','done')
        localStorage.setItem('designerdb:v1:lang','zh')""")
    p.goto(os.environ['TEST_URL']+'#/about')
    p.locator('.release-page').wait_for()
    p.evaluate("""async touch=>{
        const entities=[[300,60],[50,360],[560,360]].map(([x,y],i)=>({
          id:'n'+i,name:'Node '+i,x,y,attributes:[],fks:[]}))
        const rel={id:'r',name:'Link',x:300,y:525,attributes:[],participants:[1,2].map(i=>({
          id:'p'+i,entityId:'n'+i,role:'',min:i-1,max:'N'}))}
        const isas=[{id:'i',parentId:'n0',childIds:['n1','n2'],totality:'t',exclusivity:'e'}]
        WS.save('er',{model:{name:'Check',entities,relationships:[rel],isas},
          view:{x:50,y:touch?15:45,s:touch?.36:.78}})
        await WS.saveLocal()
        location.hash='#/tools/er'
    }""",touch)
    label=p.locator('.isa-label').first
    menu=p.locator('#erEdgeMenu')
    confirm=p.locator('dialog.nk-removal')
    label.wait_for()
    settled(p)

    def click(target):
        target.click()
        settled(p)

    def key(name):
        p.keyboard.press(name)
        settled(p)

    def assert_active_hit():
        assert menu.evaluate("""e=>{
          const a=document.activeElement,r=a.getBoundingClientRect()
          return e.contains(a)&&a.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
        }""")

    click(label)
    if not touch:
        for action in ['Delete','Backspace']:
            key(action)
            expect(label).to_have_text('(t,e)')
            expect(confirm).to_have_count(0)
            expect(menu).to_be_visible()
        click(menu.locator('[data-act=del-isa]'))
        expect(confirm).to_be_visible()
        key('Escape')
        expect(label).to_have_text('(t,e)')
        click(menu.locator('[data-v="p,o"]'))
        expect(menu).to_be_hidden()
        click(label)
        for shortcut,value in [('Control+z','t,e'),('Control+y','p,o')]:
            key(shortcut)
            expect(label).to_have_text('('+value+')')
            expect(menu.locator('.edge-menu-head b')).to_have_text('('+value+')')
            expect(menu.locator('.on[aria-pressed=true]')).to_have_attribute('data-v',value)
        key('Escape')
        key('Delete')
        expect(confirm).to_be_visible()
        key('Escape')
        expect(label).to_have_text('(p,o)')
        click(p.locator('#erNodes [data-node=n0]'))
        key('Escape')
        click(p.locator('#erOverlay [data-pid=p1]').first)
        key('Delete')
        expect(confirm).to_have_count(0)
        expect(p.locator('#erNodes [data-node=n0]')).to_be_visible()
        summary=menu.locator('summary')
        remove=menu.locator('[data-act=del-part]')
        for name in ['Tab','ArrowDown']:
            key('Home')
            for _ in range(4):
                p.keyboard.press(name)
            expect(summary).to_be_focused()
            key(name)
            expect(remove).to_be_focused()
            key('Shift+Tab')
            expect(summary).to_be_focused()
        key('Enter')
        key('Tab')
        low=menu.locator('[data-low]')
        expect(low).to_be_focused()
        low.fill('21')
        key('Backspace')
        expect(low).to_have_value('2')
        key('Escape')
        click(label)
        p.set_viewport_size(dict(width=844,height=390))
        settled(p)
    assert menu.evaluate("""e=>{
      const box=e.getBoundingClientRect(),c=document.getElementById('erCanvas').getBoundingClientRect()
      return box.bottom<=c.bottom&&box.top>=c.top&&box.left>=c.left&&box.right<=c.right
    }""")
    key('End')
    expect(menu.locator('[data-act=del-isa]')).to_be_focused()
    assert_active_hit()
    key('Home')
    assert_active_hit()
    key('End')
    key('Enter')
    expect(confirm).to_be_visible()
    click(confirm.locator('.btn--danger'))
    expect(menu).to_be_hidden()
    expect(label).to_have_count(0)
    key('Control+z')
    expect(label).to_be_visible()
    assert not errors,errors
    p.close()


with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
    for touch in (False,True):
        exercise(browser,touch)
    print('PASS menu shortcuts, explicit deletion and undo, ISA sync, range keyboard, landscape focus')
