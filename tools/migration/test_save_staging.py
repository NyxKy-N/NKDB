"""Verify a cold press, the first visible crest and Projects re-entry."""
import os
from playwright.sync_api import sync_playwright


base = os.getenv('TEST_URL', 'http://127.0.0.1:4518/').rstrip('/')
with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
    page = browser.new_page(viewport=dict(width=1440, height=900), device_scale_factor=2,
                            service_workers='block', locale='en-US')
    errors = []
    page.on('pageerror', lambda e: errors.append(type(e).__name__))
    page.add_init_script("""
        localStorage.setItem('nkdb:welcome:4','seen')
        localStorage.setItem('nkdb:workspace-tour:1','done')
        localStorage.setItem('nkdb.motion.v1','{"mode":"full","saveEffect":"aurora"}')
        window[Symbol.for('nkdb.aurora.prepare')]=()=>{}
    """)

    def visit(route, selector):
        page.goto(base + '/#/tools/' + route)
        page.locator(selector).wait_for()
        page.wait_for_function("""()=>!nkMotion.count() && !document.getAnimations().some(a=>
            a.playState==='running' && Number.isFinite(a.effect?.getComputedTiming().endTime))""")

    visit('projects', '#sort')
    page.evaluate('()=>{window.previous=document.querySelector(".ws-shell main")}')
    visit('er', '#erCanvas')
    page.evaluate("""async()=>{
        window.map=()=>document.querySelector('#nk-wave-filter feImage')?.getAttribute('href')
        window.pressed=false
        const caption=document.querySelector('#nk-save>span')
        caption.addEventListener('animationstart',e=>{
          if(e.animationName==='nk-save-press')pressed=true
        })
        new MutationObserver((rows,obs)=>{
          const c=document.querySelector('.nk-save-aurora')
          if(!c)return
          obs.disconnect()
          const t=window[Symbol.for('nkdb.aurora.timing')]
          window.primed=!!map() && t.persisted<=t.confirmed && t.confirmed<=t.mounted
        }).observe(document.body,{childList:true})
        await new Promise(resolve=>navigator.locks.request('nkdb:catalog',()=>new Promise(release=>{
            window.unlockSave=release
            resolve()
        })))
    }""")
    page.keyboard.press('Control+s')
    page.wait_for_function('pressed')
    assert page.evaluate("!document.querySelector('.nk-save-aurora,[data-nk-saved]')")
    page.evaluate('unlockSave()')
    page.wait_for_function("()=>map()?.startsWith('data:image/png;base64,')")
    assert page.evaluate('primed')
    page.wait_for_function("""()=>document.querySelector('.nk-save-aurora')?.dataset.backend &&
        Number(getComputedStyle(document.querySelector('.nk-wave-lens')).opacity)>0 &&
        getComputedStyle(document.querySelector('.nk-wave-lens')).backdropFilter.includes('nk-wave-filter')""")
    page.wait_for_function("!document.querySelector('.nk-save-aurora,.nk-wave-lens,#nk-wave-filter')")
    visit('projects', '#sort')
    assert page.evaluate('previous===document.querySelector(".ws-shell main")')
    page.locator('#query').fill('anonymous')
    visit('er', '#erCanvas')
    visit('projects', '#sort')
    assert page.evaluate('previous!==document.querySelector(".ws-shell main")')
    assert page.locator('#query').input_value() == 'anonymous'
    assert not errors, errors
    print('PASS pending press, durable confirmation, primed field and lens, clean resume, edited remount')
