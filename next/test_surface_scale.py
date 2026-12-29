"""Exercise deeper workspace controls without connecting a provider or modifying real data."""
import os
from playwright.sync_api import sync_playwright


INSPECT = """async el => {
    await document.fonts.ready
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const style=getComputedStyle(el), errors=[]
    const size=parseFloat(style.getPropertyValue('--ws-font'))||14
    const radius=style.getPropertyValue('--nk-radius').trim()
    const height=parseFloat(style.getPropertyValue('--nk-control'))
    if(radius!=='14px'||!height)errors.push(['tokens',radius,height])
    const popup=el.closest('dialog,.modal')
    if(popup&&getComputedStyle(popup).borderTopLeftRadius!=='28px')errors.push(['popup radius',getComputedStyle(popup).borderTopLeftRadius])
    if(el.scrollWidth>el.clientWidth+1)errors.push(['overflow',el.scrollWidth,el.clientWidth])
    const controls=[...el.querySelectorAll('button,select,input:not([type=checkbox],[type=range],[type=color],[type=file],[type=radio]),textarea')]
        .filter(c=>c.offsetWidth&&!c.matches('.icon-btn,.icon-x,.swatch'))
    for(const c of controls){
        const s=getComputedStyle(c)
        const close=c.matches('.nk-close')
        if(s.borderTopLeftRadius!==(close||c.matches('[type=search]')?'999px':radius)||parseFloat(s.fontSize)!==size||c.offsetHeight<height||
           (close&&c.offsetWidth!==c.offsetHeight))
            errors.push([c.outerHTML.slice(0,100),s.borderTopLeftRadius,s.fontSize,c.offsetHeight])
    }
    for(const row of el.querySelectorAll('.ws-row')){
        if(!row.offsetWidth)continue
        const s=getComputedStyle(row)
        if(s.columnGap!==s.getPropertyValue('--nk-control-gap').trim())errors.push(['row gap',s.columnGap])
    }
    return {count:controls.length, errors}
}"""


def check(locator, stage):
    result = locator.evaluate(INSPECT)
    assert result['count'] and not result['errors'], (stage, result)
    return result['count']


base = os.environ.get('TEST_URL', 'http://localhost:4174/').rstrip('/') + '/'
with sync_playwright() as pw:
    for name in ['chrome', 'firefox', 'webkit']:
        browser = pw.chromium.launch(channel='chrome') if name == 'chrome' else getattr(pw, name).launch()
        count = 0
        for lang, width in [('zh', 375), ('it', 768), ('en', 1440)]:
            page = browser.new_page(service_workers='block', reduced_motion='reduce',
                                    viewport={'width': width, 'height': 850})
            page.set_default_timeout(6500)
            page.add_init_script(f"""localStorage.setItem('nkdb:workspace-tour:1','done')
                localStorage.setItem('nkdb:welcome:4','seen')
                localStorage.setItem('designerdb:v1:lang','{lang}')""")
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.goto(base + '#/tools/projects')
            page.locator('#nk-save').wait_for()
            scales=page.evaluate('''() => ['#nk-save','#query','.ws-cards article[data-card]','.nk-export-options'].map(s=>
                getComputedStyle(document.querySelector(s)).borderTopLeftRadius)''')
            assert scales==['999px','999px','24px','20px'], (name,width,scales)
            checkmark=page.locator('input[data-pick]').first
            checkmark.focus()
            checkmark.press('Space')
            assert checkmark.is_checked()
            assert checkmark.evaluate("e=>getComputedStyle(e,'::before').content!=='none'")
            checkmark.press('Space')
            assert not checkmark.is_checked()
            modal = page.locator('dialog.nk-spaces-dialog[open]')
            page.locator('.nk-workspace-bar button').first.click()
            modal.locator('section details summary').first.click()
            count += check(modal, (name, width, 'manage'))
            modal.locator('header button').click()
            page.locator('[data-space-cloud]').first.click()
            modal.locator('.ws-private input').first.wait_for()
            count += check(modal, (name, width, 'cloud'))
            modal.locator('header button').click()
            page.locator('.ws-cards .ws-fold summary').first.click()
            page.locator('[data-do^="duplicate:"]').first.click()
            modal.locator('select').wait_for()
            count += check(modal, (name, width, 'duplicate'))
            modal.locator('header button').click()
            page.goto(base + '#/tools/settings')
            page.locator('#nickname').wait_for(state='attached')
            display = page.locator('.workspace-prefs>article:has(#font)')
            count += check(display, (name, width, 'settings'))
            assert not errors, (name, width, errors)
            page.context.close()
        browser.close()
        print(name, count, 'deep control checks')
