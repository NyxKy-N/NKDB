"""Check the dense ER worker renderer and switching back to compatibility."""
import os


from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(service_workers="block", viewport={"width": 1500,"height":920})
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.add_init_script("""localStorage.setItem('nkdb.performance.v1','fast');window.showSaveFilePicker=undefined;window.jobs=[];
      window.Worker=class extends Worker{
        constructor(...args){super(...args);jobs.push(this)}
      }""")
    page.goto(os.environ["TEST_URL"] + "#/about")
    page.wait_for_selector(".release-page")
    page.evaluate("""() => {
      const entities=Array.from({length:450},(_,i)=>({
        id:'e'+i,name:'E'+i,x:180*(i%20),y:145*Math.floor(i/20),
        attributes:Array.from({length:5},(_,j)=>({id:'a'+i+'_'+j,name:'field'+j,multi:j===1,children:j===2?[{id:'sub'+i,name:'child'}]:[]})),fks:[]
      }))
      if(!WS.save('er',{model:{name:'Dense',entities,relationships:[],isas:[]},view:{x:50,y:45,s:.20}}))throw Error('save')
      location.hash='#/tools/er'
    }""")
    page.wait_for_selector('#erEdges[data-raster]', state='attached',timeout=60000)
    layer=page.locator('canvas[data-stems]').first
    layer.wait_for(state='attached',timeout=8000)
    mode=layer.get_attribute('data-stems')
    assert mode in ('canvas','webgl2')
    assert layer.get_attribute('data-edge-renderer')=='worker'
    sheet=page.locator('.nk-node-sheet[data-node-renderer]')
    sheet.wait_for(state='attached')
    nodes=sheet.get_attribute('data-node-renderer')
    assert nodes in ('webgl2','canvas')
    assert sheet.evaluate('canvas=>canvas.getContext("2d").getImageData(0,0,canvas.width,canvas.height).data.some(value=>value!==0)')
    fields=sheet.get_attribute('data-field-renderer')
    assert fields in ('webgl2','canvas')
    assert page.locator('#erAttrNodes [data-raster]').count()>=128
    print('Fast renderer:',mode,'Nodes:',nodes,'Attributes:',fields)
    page.evaluate('''()=>{
      localStorage.setItem('nkdb.performance.v1','compatibility')
      dispatchEvent(new Event('nk:performance'))
    }''')
    page.wait_for_selector('canvas[data-stems=canvas]',state='attached',timeout=5000)
    page.wait_for_selector('.nk-node-sheet[data-node-renderer=canvas]',state='attached',timeout=5000)
    page.wait_for_selector('.nk-node-sheet[data-field-renderer=canvas]',state='attached',timeout=5000)
    # Restore fast mode to catch destroyed GL contexts and invalid atlas reuse.
    page.evaluate('''()=>{
      localStorage.setItem('nkdb.performance.v1','fast')
      dispatchEvent(new Event('nk:performance'))
    }''')
    if fields=='webgl2':
        page.wait_for_selector('.nk-node-sheet[data-field-renderer=webgl2]',state='attached',timeout=5000)
    assert not errors,errors
    print('PASS compatibility fallback')
    browser.close()
