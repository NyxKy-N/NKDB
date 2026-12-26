from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    with pw.chromium.launch(channel='chrome') as browser:
        p=browser.new_page(viewport=dict(width=1440,height=900),device_scale_factor=1,service_workers='block')
        p.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done')")
        p.goto("http://localhost:4174/#/tools/projects")
        p.locator('.nk-project-menu summary').wait_for()
        p.evaluate("""()=>{
          window.framesMs=[]
          window.longTasks=[]
          new PerformanceObserver(e=>longTasks.push(...e.getEntries().map(t=>t.duration))).observe({type:'longtask'})
          let prev
          requestAnimationFrame(function tick(t){
            if(prev)framesMs.push(t-prev)
            prev=t;requestAnimationFrame(tick)
          })
        }""")
        for theme in ['light','dark','contrast','darkContrast']:
            p.evaluate("mode=>{WS.set('prefs',{dark:mode.startsWith('dark'),contrast:mode.toLowerCase().includes('contrast')});WS.prefs()}",theme)
            for forced in ('none','active'):
                p.emulate_media(forced_colors=forced)
                p.locator('.nk-project-menu summary').click()
                p.locator('.nk-project-menu [data-device-account]').click()
                p.wait_for_selector('.nk-account .nk-providers')
                p.evaluate("()=>Promise.all(document.querySelector('.nk-account').getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{})))")
                assert p.evaluate("()=>{const d=document.querySelector('.nk-account');return d.scrollWidth<=d.clientWidth+1}")
                p.locator('.nk-account nav a').first.click()
                p.wait_for_selector('.nk-account',state='detached')
        print(p.evaluate("""()=>{
            const a=framesMs.sort((x,y)=>x-y)
            return {frames:a.length,p95:a[Math.ceil(a.length*.95)-1],over33:a.filter(n=>n>33.34).length,longTasks}
        }"""))
