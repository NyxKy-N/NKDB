"""Verify the painted handoff and keyboard state in the four editor tab strips."""
import os
from playwright.sync_api import sync_playwright

base=os.getenv('TEST_URL','http://localhost:4174/').rstrip('/')+'/'
# Observe the frame in which the animated marker disappears. Waiting only
# for a settled page would miss the second colour transition entirely.
handoff="""async ([selector,index])=>{
  const bar=document.querySelector(selector)
  const buttons=[...bar.querySelectorAll(':scope>button')].filter(el=>el.offsetWidth)
  const target=buttons[index], filter=bar.matches('.nk-outline-track')
  const badge=target.querySelector('.cnt')
  target.click()
  if(bar.querySelector('[data-nk-generated]'))throw Error('Tab change acknowledged a download')
  const marker=filter?bar.querySelector('i'):bar
  const flight=marker.getAnimations({subtree:true}).find(a=>filter?
    a.effect.target===marker&&a.effect.getKeyframes().some(k=>k.transform):a.animationName==='nk-tab-slide')
  const ink=target.getAnimations().find(a=>a.id==='nk-selection-ink')
  if(!flight||!ink)throw Error('Missing slide or ink')
  const paint=()=>[target,badge].filter(Boolean).map(el=>getComputedStyle(el).color).join('|')
  const bg=()=>getComputedStyle(filter?marker:bar,filter?null:'::before').backgroundColor
  const layers=bar.getAnimations({subtree:true}).filter(a=>a===flight||a.id==='nk-selection-ink')
  for(const a of layers){a.pause();a.currentTime=a.effect.getTiming().duration*.92}
  const text=paint(),fill=bg()
  if(fill==='rgba(0, 0, 0, 0)'||getComputedStyle(target).mixBlendMode!=='normal')throw Error('Bad marker')
  for(const a of layers)a.finish()
  await flight.finished
  const frame=()=>new Promise(requestAnimationFrame)
  let landed=0
  for(let i=0;i<8;i++){
    await frame()
    const moving=bar.matches('[data-nk-slide],.nk-filter-moving')
    const color=moving||filter?bg():getComputedStyle(target).backgroundColor
    if(color!==fill||paint()!==text)throw Error('Flash: '+[i,fill,color,text,paint()])
    if(!moving&&++landed===3)break
  }
  if(!landed||target.getAnimations().some(a=>['color','background-color'].includes(a.transitionProperty)))
    throw Error('A second transition started')
  if(filter)return target.getAttribute('aria-pressed')==='true'
  return target.getAttribute('aria-selected')==='true'
}"""

def check_tab(page, group, index):
    assert group.evaluate("""(bar,i)=>{
      const tabs=[...bar.querySelectorAll('[role=tab]')].filter(t=>t.offsetWidth)
      return tabs[i]===document.activeElement&&tabs.every((t,j)=>{
        const panel=document.getElementById(t.getAttribute('aria-controls'))
        return t.classList.contains('active')===(i===j)&&t.tabIndex===(i===j?0:-1)
          &&t.getAttribute('aria-selected')===String(i===j)
          &&panel?.getAttribute('aria-labelledby')===t.id&&panel.classList.contains('hidden')===(i!==j)
      })
    }""",index)
    page.wait_for_function("!document.querySelector('[data-nk-slide]')")

with sync_playwright() as pw,pw.chromium.launch(channel='chrome') as browser:
    p=browser.new_page(viewport=dict(width=1440,height=900),service_workers='block')
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.set_default_timeout(12000)
    p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
      localStorage.setItem('nkdb:workspace-tour:1','done')
      localStorage.setItem('designerdb:v1:lang','zh')""")
    p.goto(base+'#/tools/projects')
    p.locator('#sort').wait_for()
    p.evaluate("DDB.setSqlUnlocked(true)")
    for tool in ('er','noer','ra','translater'):
        sel='.tr-out-tabs' if tool=='translater' else '.tabbar'
        p.goto(base+'#/tools/'+tool)
        bar=p.locator(sel).first
        bar.wait_for()
        p.evaluate("nkMotion.configure({mode:'full',speed:1,disabled:[]})")
        p.evaluate('document.fonts.ready')
        p.wait_for_function('!nkMotion.count()')
        if tool=='translater':
            p.locator('[data-tr=add-table]').click()
            p.locator('[data-table-name]').first.fill('Orders')
        for dark in (False,True):
            p.evaluate("dark=>DDB_BOOT.theme({auto:false,dark,contrast:false})",dark)
            p.wait_for_function("!document.getAnimations().some(a=>a.transitionProperty==='color')")
            for i in [1,0]:
                assert p.evaluate(handoff,[sel,i])
            if tool=='er':
                for i in [3,0]:
                    assert p.evaluate(handoff,['.nk-outline-track',i])
        buttons=bar.locator('button:visible')
        buttons.first.focus()
        assert bar.evaluate("""async g=>{
          const running=()=>g.parentElement.getAnimations({subtree:true})
          await Promise.allSettled(running().filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished))
          g.querySelector('button').click()
          await new Promise(requestAnimationFrame)
          return !running().some(a=>
            a.effect.target.matches('.insp-section')&&a.effect.getKeyframes()[0].opacity==='0.55')
        }""")
        p.keyboard.press('ArrowRight')
        p.keyboard.press('ArrowLeft')
        check_tab(p,bar,0)
        p.keyboard.press('End')
        check_tab(p,bar,buttons.count()-1)
        p.keyboard.press('ArrowRight')
        check_tab(p,bar,0)
        p.evaluate("nkMotion.configure({mode:'off'})")
        p.keyboard.press('ArrowLeft')
        check_tab(p,bar,buttons.count()-1)
        p.keyboard.press('Home')
        check_tab(p,bar,0)
        if tool=='er':
            p.evaluate("DDB.setSqlUnlocked(false)")
            p.keyboard.press('End')
            check_tab(p,bar,1)
            p.evaluate("DDB.setSqlUnlocked(true)")
            p.keyboard.press('Home')
            check_tab(p,bar,0)
            row=p.locator('.nk-outline-track')
            row.locator('button').first.focus()
            p.keyboard.press('End')
            assert row.locator('button').last.get_attribute('aria-pressed')=='true'
            p.keyboard.press('Home')
            assert row.locator('button').first.get_attribute('aria-pressed')=='true'
        print('PASS',tool,'light/dark handoff, rapid reversal, keyboard and inactive motion',flush=True)
    assert not errors,errors
