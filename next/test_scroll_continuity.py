"""Exercise the actual command list and the pinned release index with isolated data."""
import os
from playwright.sync_api import sync_playwright,expect

base=os.getenv('TEST_URL','http://localhost:4174/').rstrip('/')+'/#/'
with sync_playwright() as pw,pw.chromium.launch(channel='chrome') as browser:
    for width in (1440,390):
        page=browser.new_page(viewport=dict(width=width,height=820),service_workers='block',locale='zh-CN')
        page.set_default_timeout(8000)
        errors=[]
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
          localStorage.setItem('nkdb:workspace-tour:1','done')
          localStorage.setItem('designerdb:v1:lang','zh')
          localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')""")
        page.goto(base+'tools/projects')
        page.locator('#sort').wait_for()
        page.evaluate("()=>{for(let i=0;i<15;i++)WS.create('Sample '+i,{},null)}")
        page.reload()
        page.locator('#sort').wait_for()
        page.wait_for_function('()=>!nkMotion.count()')
        page.keyboard.press('Control+k')
        panel=page.locator('#nk-results')
        panel.wait_for()
        field=page.locator('.nk-commands input')
        assert field.evaluate("e=>parseFloat(getComputedStyle(e).borderRadius)>100")
        page.wait_for_function('()=>!nkMotion.count()')
        size=panel.evaluate('e=>[e.scrollHeight,e.clientHeight]')
        assert size[0]>size[1]
        for offset,expected in [(0,[False,True]),(94,[True,True]),(99999,[True,False])]:
            panel.evaluate('(e,y)=>e.scrollTop=y',offset)
            page.wait_for_function("""states=>{
              const e=document.getElementById('nk-results')
              return ['data-above','data-below'].every((k,i)=>e.hasAttribute(k)===states[i])
            }""",arg=expected)
            assert panel.evaluate('e=>[e.scrollHeight,e.clientHeight]')==size
            if not page.evaluate("document.documentElement.hasAttribute('data-nk-economy')"):
                actual=panel.evaluate("""e=>['::before','::after'].map(p=>{
                  const s=getComputedStyle(e,p)
                  return s.visibility==='visible'&&s.backdropFilter.startsWith('blur(')&&s.maskImage.includes('gradient')&&s.pointerEvents==='none'
                })""")
                assert actual==expected,actual
                if page.evaluate("'chrome' in window"):
                    expect(page.locator('#nk-edge-masks')).to_have_count(1)
                    assert panel.evaluate("""e=>['::before','::after'].every((p,i)=>
                      getComputedStyle(e,p).filter.includes(i?'nk-fade-bottom':'nk-fade-top'))""")
        field.press('Home')
        expect(panel.locator('[aria-selected=true]')).to_be_in_viewport(ratio=.95)
        field.fill('Sample 14')
        page.wait_for_function("!document.querySelector('#nk-results:is([data-above],[data-below])')")
        field.press('Escape')
        page.locator('.nk-commands').wait_for(state='detached')
        page.goto(base+'changelog')
        page.locator('.release-list').wait_for()
        page.wait_for_function('()=>!nkMotion.count()')
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        page.evaluate('window.scrollTo(0,320)')
        page.locator('#view[data-page-above][data-page-below]').wait_for()
        page.locator('.release-filters input').fill('v4.5.0')
        expect(page.locator('.release-list details')).to_have_count(1)
        expect(page.locator('.release-list details[open]')).to_have_attribute('data-version','4.5.0')
        page.locator('.to-latest').click()
        expect(page.locator('.release-filters input')).to_have_value('')
        assert not errors,errors
        print('PASS scroll boundaries, keyboard, filtering and archive',width)
        page.close()
