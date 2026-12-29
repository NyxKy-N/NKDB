"""Interrupt a live React button and update a project without replacing its DOM."""
from playwright.sync_api import sync_playwright

with sync_playwright() as pw,pw.chromium.launch(channel="chrome") as b:
    p=b.new_page(viewport=dict(width=1440,height=900),service_workers="block")
    p.set_default_timeout(12000)
    p.add_init_script("""
      localStorage.setItem('nkdb:welcome:4','seen')
      localStorage.setItem('nkdb:workspace-tour:1','done')
      localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')
      window.owned=name=>nkMotion.diagnostics().owners.filter(v=>v===name).length
    """)
    errors=[]
    p.on("pageerror",lambda e: errors.append(str(e)))
    p.goto("http://127.0.0.1:4518/#/tools/projects")
    button=p.locator('button[data-slot=button][data-do^="open:"]').first
    button.wait_for()
    button.evaluate("""node=>{
      window.originalButton=node
      node.focus()
      const key=(type,key)=>node.dispatchEvent(new KeyboardEvent(type,{bubbles:true,key}))
      key("keydown"," ")
      key("keyup","Shift")
      window.afterShift=owned("animate-ui")
      key("keyup"," ")
      key("keydown","Enter")
      key("keyup","Enter")
      window.afterRestart=owned("animate-ui")
    }""")
    assert p.evaluate("afterShift===1 && afterRestart===1")
    p.wait_for_function("!owned('animate-ui')")
    assert p.evaluate("!originalButton.style.transform")
    p.keyboard.press("Control+s")
    p.locator(".nk-save-aurora").wait_for(state="attached")
    assert button.evaluate("node=>node===originalButton && document.activeElement===node")
    p.evaluate("dispatchEvent(new Event('blur'))")
    preview=p.locator("[data-project-preview]").first
    p.mouse.move(1,1)
    preview.evaluate("""el=>{
      const rect=el.getBoundingClientRect()
      const measure=el.getBoundingClientRect.bind(el)
      window.measures=0
      el.getBoundingClientRect=()=>{measures++;return measure()}
      for(let i=0;i<100;i++)el.dispatchEvent(new PointerEvent("pointermove",{
        clientX:rect.left+i,clientY:rect.top+5,pointerType:"mouse"}))
    }""")
    p.wait_for_function("owned('react-bits')===1")
    assert p.evaluate("measures===1")
    preview.dispatch_event("pointerleave")
    p.wait_for_function("!owned('react-bits')")
    assert p.evaluate("!document.querySelector('.nk-preview-light').getAttribute('style')")
    assert not errors,errors
    print("PASS matching key, re-press, checkpoint focus and coalesced pointer light")
