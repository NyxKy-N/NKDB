"""Manual ordering stays local. A restore may not overwrite edits made during review."""
import os

from playwright.sync_api import sync_playwright


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    page = browser.new_page(service_workers='block', viewport={'width': 1460,'height':980})
    page.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done')")
    page.set_default_timeout(12000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(os.environ['TEST_URL']+'#/tools/projects')
    page.wait_for_selector('#sort')
    page.evaluate("""async()=>{
      WS.save('notes',{text:'old'})
      await WS.snapshot('first')
      WS.save('notes',{text:'new'})
      for(const [name,updated] of [['team A',3],['other',2],['team B',1]]){
        const pid=await WS.create(name,{},null)
        WS.meta({updated},pid)
      }
    }""")
    page.reload()
    order = page.locator('#sort')
    order.select_option('manual')
    cards = page.locator('.ws-cards > article')
    def names():
        return cards.locator('h2').all_text_contents()
    start = names()
    assert start[1:] == ['team A','other','team B'], start
    history = page.locator('.ws-cards .ws-active .ws-versions')
    history.locator('summary').first.click()
    history.locator('[data-do^="diff:"]').first.click()
    history.locator('[data-diff] pre').first.wait_for()
    page.select_option('#card-view','list')
    order.select_option('A–Z')
    order.select_option('manual')
    assert history.locator('[data-diff] pre').first.is_visible()
    history.locator('summary').first.click()
    if page.evaluate("nkMotion.enabled('page') && CSS.supports('selector(::details-content)') && CSS.supports('transition-behavior: allow-discrete')"):
        assert history.evaluate('''box=>!box.open && !!box.querySelector('[data-diff] pre')''')
    page.fill('#query','team')
    cards.first.locator('[data-order-handle]').press('ArrowDown')
    assert names() == ['team B','team A']
    page.fill('#query','')
    assert names() == [start[0],'team B','other','team A']
    page.select_option('#card-view','cards')
    # Chrome's native drag snapshots its drop point. Wait for the list-to-grid
    # transform to finish before measuring it, without relaxing the order checks.
    page.wait_for_function("!document.getAnimations().some(a=>a.id==='nk-cards')")
    cards.nth(1).locator('[data-order-handle]').drag_to(cards.nth(2).locator('h2'))
    assert names() == [start[0],'other','team B','team A']
    cards.last.locator('[data-order-step="-1"]').click()
    page.reload()
    order.wait_for()
    assert order.input_value() == 'manual'
    assert names() == [start[0],'other','team A','team B']
    history.locator('summary').first.click()
    page.evaluate("""()=>{
      const replace=WS.replaceVersion
      WS.replaceVersion=async(...args)=>{
        try{await replace(...args);window.statusCode=200}
        catch(e){window.statusCode=e.status||500;throw e}
      }
    }""")
    history.locator('[data-do^="restore:"]').first.click()
    dialog=page.locator('dialog.nk-confirm[open]')
    dialog.wait_for()
    page.evaluate("window.summary=document.querySelector('dialog.nk-confirm p').textContent;WS.save('notes',{text:'concurrent edit'})")
    dialog.locator('button[value=ok]').click()
    page.wait_for_function('window.statusCode!==undefined')
    assert page.evaluate('statusCode===412 && summary.includes("notes")')
    assert page.evaluate("""async()=>{
      const project=await WS.pack()
      return project.data.notes.text==='concurrent edit' && project.history.length===1
    }""")
    assert not errors, errors
    browser.close()
    print('PASS manual reorder, filtered results, retained open history, stale restore rejection')
