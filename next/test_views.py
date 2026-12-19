"""Cross-editor Vue fields, retained models, rasterized cards and recovery from selection."""
from playwright.sync_api import sync_playwright
import os

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    page = browser.new_page(service_workers='block',viewport={'width':1500,'height':920},device_scale_factor=2)
    page.set_default_timeout(12000)
    errors = []
    page.on('pageerror',lambda e: errors.append(str(e)))
    def go(tool):
        page.goto(os.environ['TEST_URL']+'#/tools/'+tool)
        page.wait_for_selector('body[data-route='+tool+'] .view-tool')
    def raster(tool):
        page.locator('#'+tool+'Canvas').click(position={'x':40,'y':60})
        page.mouse.move(2,2)
        page.wait_for_selector('#'+tool+'Nodes > [data-raster]', state='attached')
        assert page.evaluate("""id=>{
          const c=document.querySelector('#'+id+'Canvas .nk-card-sheet')
          return c.width>0 && !c.hidden && c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(x=>x)
        }""",tool)
    go('er')
    page.locator('[data-act=add-entity]').first.click()
    page.locator('[data-act=add-attr-sel]').first.click()
    page.wait_for_function("""()=>document.activeElement?.dataset.bind?.includes('"t":"attr"')""")
    page.keyboard.type('Address')
    page.locator('#erTabInsp [data-act=add-child]').click()
    page.locator('#erTabInsp [data-act=sel-child]').click()
    child = page.locator('#erTabInsp [data-act=attr-card]')
    child.select_option('multi1')
    page.wait_for_function("document.querySelector('[data-owner-kind=attr] .er-attr-card')?.textContent==='(1,N)'")
    assert child.input_value()=='multi1'
    page.locator('#erCanvas').dblclick(position={'x':36,'y':50})
    assert page.locator('#erNodes [data-node]').count()==1
    page.locator('#erAttrNodes [data-owner-kind=attr] .er-attr-name').dblclick()
    page.wait_for_selector('[data-owner-kind=attr] [contenteditable=true]')
    page.keyboard.type('Street')
    page.locator('#erCanvas').click(position={'x':36,'y':50})
    assert page.locator('[data-owner-kind=attr] .er-attr-name').text_content()=='Street'
    page.wait_for_selector('#erAttrNodes .is-composite[data-raster]',state='attached')
    go('noer')
    page.locator('[data-act=add-col]').first.click()
    page.locator('#noerTabInsp input').first.fill('Orders')
    page.locator('#noerTabInsp [data-act=add-field]').first.click()
    page.locator('#noerTabInsp .ty').last.select_option('object')
    page.locator('#noerTabInsp [data-act=add-child]').first.click()
    assert page.locator('#noerTabInsp .attr-children input.nm').count()==1
    raster('noer')
    go('ra')
    page.locator('[data-kind=relation]').first.click()
    page.locator('#raTabInsp [data-bind=name]').fill('Orders')
    page.locator('#raTabInsp [data-bind=cols]').fill('number, total')
    raster('ra')
    go('translater')
    page.locator('.tr-table-name').first.fill('Customer')
    go('er')
    assert page.locator('#erNodes [data-node]').count()==1
    assert page.locator('[data-owner-kind=attr] .er-attr-name').text_content()=='Street'
    go('translater')
    assert page.locator('.tr-table-name').first.input_value()=='CUSTOMER'
    assert page.evaluate("WS.get('translater')?.tables?.[0]?.name==='CUSTOMER'")
    assert not errors,errors
    print('PASS four tools, subattribute cardinality, name, nested document, algebra and 2x Canvas')
    browser.close()
