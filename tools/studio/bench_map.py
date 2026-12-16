"""Run from the root with v2.3.7 extracted to desktop/dist/base237. Local Chrome only."""

import os

from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    b = pw.chromium.launch(channel="chrome")
    for prefix, label in [("desktop/dist/base237/", "before"), ("", "after")]:
        p = b.new_page(
            viewport={"width": 1366, "height": 768},
            reduced_motion="reduce",
            service_workers="block",
        )
        p.goto(os.environ["TEST_URL"] + prefix + "#/about")
        p.wait_for_selector(".info-page")
        p.evaluate("""()=>{
  const entities=Array.from({length:120},(_,i)=>({id:'el'+i,name:'E'+i,x:300*(i%12)-1700,y:180*Math.floor(i/12)-800,attributes:[],fks:[]}));
  WS.set('canvas',{map:true});
  WS.save('er',{model:{name:'Map QA',entities,relationships:[],isas:[]},view:{x:150,y:50,s:.35}});
  location.hash='#/tools/er';
  }""")
        p.wait_for_selector("#erCanvas .ws-map,#erCanvas .nk-map canvas")
        p.wait_for_timeout(600)
        p.screenshot(path="desktop/dist/nkqa/map-" + label + ".png")
        result = p.evaluate("""async()=>{
    let draws=0,frames=0;
    const c=document.querySelector('#erCanvas .ws-map,#erCanvas .nk-map canvas').getContext('2d');
    const orig=c.clearRect.bind(c);
    c.clearRect=(...args)=>{draws++;orig(...args)};
    const t=performance.now(),canvas=document.getElementById('erCanvas'),r=canvas.getBoundingClientRect();
    while(performance.now()-t<4000){
      await new Promise(resolve=>requestAnimationFrame(resolve));
      canvas.dispatchEvent(new WheelEvent('wheel',{clientX:r.left+200,clientY:r.top+200,deltaY:(frames%20<10?6:-6),bubbles:true,cancelable:true}));
      frames++;
    }
    const s=(performance.now()-t)/1000;
    return [Math.round(frames/s*10)/10,Math.round(draws/s*10)/10,Math.round(performance.memory.usedJSHeapSize/1048576)];
  }""")
        print(label, result, flush=True)
        p.close()
    b.close()
