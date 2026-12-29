"""Verify the real translatER underline pass and dock label on both loopback builds."""
import os
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


FIXTURE = """() => {
    const tables=[
      {id:'zero', name:'Draft', attrs:[]},
      {id:'one', name:'Client', attrs:[{id:'id',name:'Id',pk:true}]},
      {id:'two', name:'Line', attrs:[{id:'a',name:'Client',pk:true},{id:'b',name:'Item',pk:true}]}
    ]
    if(!WS.save('translater',{model:null,tables}))throw Error('fixture write failed')
    location.hash='#/tools/translater'
}"""

MEASURE = """async () => {
    await document.fonts.ready
    const frame=()=>new Promise(requestAnimationFrame)
    await frame()
    await frame()
    const groups=[...document.querySelectorAll('#trTables .tr-chips')]
    const counts={},targets=[]
    const zero=groups.find(e=>e.dataset.chips==='zero')
    const one=groups.find(e=>e.dataset.chips==='one')
    const two=groups.find(e=>e.dataset.chips==='two')
    // A React row can retain its previous classes and inline underline style.
    zero.classList.add('is-pk-wrapped')
    zero.querySelector('.tr-pk-line').style.display='block'
    function watch(el,key){
      counts[key]=0
      targets.push(el)
      const read=el.getBoundingClientRect
      el.getBoundingClientRect=function(){
        counts[key]++
        return read.call(this)
      }
    }
    try {
      for(const row of groups){
        watch(row,row.dataset.chips)
        for(const chip of row.querySelectorAll('[data-chip]'))watch(chip,chip.dataset.chip)
      }
      // These invalidations must share the same scheduled read/write pass.
      document.fonts.dispatchEvent(new Event('loadingdone'))
      document.fonts.dispatchEvent(new Event('loadingdone'))
      await frame()
    } finally {
      for(const el of targets)delete el.getBoundingClientRect
    }
    const aligned=group=>{
      const line=group.querySelector('.tr-pk-line')
      const keys=group.querySelectorAll('.tr-chip.pk')
      const first=keys[0].getBoundingClientRect()
      const last=keys[keys.length-1].getBoundingClientRect()
      const rect=group.getBoundingClientRect()
      const equal=(value,expected)=>Math.abs(parseFloat(value)-expected)<0.01
      return line.style.display==='block' && equal(line.style.left,first.left-rect.left)
        && equal(line.style.width,Math.max(10,last.right-first.left))
        && equal(line.style.top,first.bottom-rect.top+3)
    }
    return {counts,cleared:!zero.classList.contains('is-pk-wrapped')
      &&zero.querySelector('.tr-pk-line').style.display==='none',aligned:aligned(one)&&aligned(two)}
}"""


def verify(browser, base):
    url = urlsplit(base)
    if url.scheme != 'http' or url.hostname not in ('localhost', '127.0.0.1') or url.username or url.query:
        raise ValueError('Use a local isolated build')
    page = browser.new_page(viewport={'width': 1440, 'height': 900}, locale='en',
                            service_workers='block', reduced_motion='reduce')
    page.set_default_timeout(12000)
    errors = []
    page.on('pageerror', lambda error: errors.append(type(error).__name__))
    page.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
        localStorage.setItem('nkdb:workspace-tour:1','done')
        localStorage.setItem('designerdb:v1:lang','en')""")
    try:
        page.goto(base.rstrip('/') + '/#/tools/er')
        page.locator('#erCanvas').wait_for()
        page.evaluate(FIXTURE)
        page.locator('[data-chips=two] .tr-pk-line').wait_for()
        data = page.evaluate(MEASURE)
        assert data['counts'] == {'zero': 0, 'one': 1, 'id': 1, 'two': 1, 'a': 1, 'b': 1}, data
        assert data['cleared'] and data['aligned'], data
        page.locator('[data-chip=id]').click()
        page.locator('#trMenu [data-chip-act=pk]').click()
        page.locator('[data-chips=one] .tr-pk-line').wait_for(state='hidden')
        assert page.locator('[data-chips=one] .tr-chip.pk').count() == 0
        assert page.locator('[data-chips=two] .tr-pk-line').is_visible()
        assert page.evaluate("""() => {
            const button=document.querySelector('.nk-layout-open'), label=button.firstChild
            dispatchEvent(new Event('resize'))
            dispatchEvent(new Event('resize'))
            return !!label && button.firstChild===label && button.textContent==='Panels'
        }""")
        page.locator('.nk-layout-open').click()
        page.locator('[data-dock=focus]').click()
        page.wait_for_function("document.querySelector('.nk-layout-open').textContent==='Leave focus mode'")
        assert not errors, errors
        print('PASS', url.port, 'primary key read counts, geometry, cleanup, stable dock label and focus')
    finally:
        page.close()


if __name__ == '__main__':
    with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
        verify(browser, os.getenv('TEST_URL', 'http://localhost:4174/'))
        verify(browser, os.getenv('TEST_EXAM_URL', 'http://localhost:4519/'))
