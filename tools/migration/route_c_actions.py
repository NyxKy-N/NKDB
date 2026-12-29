"""Local-only route C interaction trace. Run separately from cold-process samples."""
import argparse
import gzip
import hashlib
import json
import math
import sys
import traceback
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright
from route_c_cases import ROOT, SELECTOR, replay


INIT = """
// Exercise the real Blob download as in test_commands.py. The OS picker has no headless confirmation.
window.showSaveFilePicker=undefined
localStorage.setItem('nkdb:welcome:4','seen')
localStorage.setItem('nkdb:workspace-tour:1','done')
localStorage.setItem('designerdb:v1:lang','en')
localStorage.setItem('nkdb.motion.v1','{"mode":"full","speed":1}')
window.obs={frames:[],long:[],inputs:[],save:[]}
if(window===top){
  requestAnimationFrame(function tick(t){
    obs.frames.push([t,performance.now()])
    requestAnimationFrame(tick)
  })
  for(const name of ['pointerdown','pointerup','wheel','keydown','input'])
    addEventListener(name,e=>obs.inputs.push([name,e.timeStamp,performance.now()]),true)
  new PerformanceObserver(list=>list.getEntries().forEach(e=>obs.long.push([e.startTime,e.duration])))
    .observe({type:'longtask'})
  new MutationObserver(rows=>{
    for(const row of rows)if(row.target.id==='nk-save')
      obs.save.push([row.target.dataset.savePhase,performance.now()])
  }).observe(document,{subtree:true,attributes:true,attributeFilter:['data-save-phase']})
}
"""
DRAIN = """async()=> {
  const until=performance.now()+30000
  for(let idle=0;idle<2;){
    if(performance.now()>until)throw new Error('Animation drain timeout')
    await new Promise(r=>requestAnimationFrame(r))
    idle=document.getAnimations().every(a=>a.playState!=='running'||
      !Number.isFinite(a.effect?.getComputedTiming().endTime))?idle+1:0
  }
  return true
}"""
POINT = """([tool,selector])=>{
 const canvas=document.querySelector('#'+tool+'Canvas').getBoundingClientRect()
 for(const node of document.querySelectorAll(selector)){
   const r=node.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2
   if(x<canvas.left+12||x>canvas.right-94||y<canvas.top+12||y>canvas.bottom-65)continue
   const target=document.elementFromPoint(x,y)
   if(!target||target.closest('button,input,select,[data-act],.zoom-chip'))continue
   if(node.contains(target)||tool==='er'&&target.closest('#erCanvas'))return [x,y]
 }
}"""
NODE={'er':'#erNodes [data-node]','ra':'#raNodes .ra-node','noer':'#noerNodes .noer-head'}
STABLE_POINT = """async args=>{
 const read=POINT
 const until=performance.now()+30000
 let a=read(args)
 for(let i=0;i<3;){
   if(performance.now()>until)throw new Error('Diagram target unstable')
   await new Promise(r=>requestAnimationFrame(r))
   const next=read(args)
   i=JSON.stringify(a)===JSON.stringify(next)?i+1:0
   a=next
 }
 return a??null
}""".replace('POINT',POINT)


def sample(browser, base, exam, case, trajectory, result):
    raw=gzip.decompress((ROOT/case['file']).read_bytes())
    assert len(raw)==case['bytes'] and hashlib.sha256(raw).hexdigest()==case['sha256']
    tool=case['tool']
    table=tool=='translater'
    ctx=browser.new_context(viewport={'width':1440,'height':900},device_scale_factor=2,
                            locale='en-US',service_workers='block',accept_downloads=True)
    ctx.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url)[:2]==urlsplit(base)[:2] else r.abort())
    p=ctx.new_page()
    p.set_default_timeout(30000)
    p.on('pageerror',lambda e:result['errors'].append(type(e).__name__))
    p.on('console',lambda msg:result['errors'].append('console') if msg.type=='error' else None)
    p.add_init_script(INIT)
    def start(name):
        result['stage']=name
        print(case['file'],result['edition'],result['round'],name,flush=True)
        result['events'].append([name,p.evaluate('performance.now()')])
    def settle():
        p.wait_for_function(DRAIN)
        result['events'][-1].append(p.evaluate('performance.now()'))
    def state():
        # Drafts are JSON. Avoid Playwright wrapping every scalar of dense models.
        return json.loads(p.evaluate("""tool=>{
          dispatchEvent(new Event('nkdb:flush'))
          const draft=DDB.draft.load(tool)
          return JSON.stringify(tool==='translater'?draft.tables:draft.model)
        }""",tool))
    try:
        p.goto(base+'#/tools/projects')
        p.locator('#sort').wait_for()
        assert p.evaluate("window.NKDB_EDITION==='exam'")==exam
        assert p.evaluate('([tool,data])=>WS.save(tool,JSON.parse(data))',[tool,raw.decode('utf-8')])
        start('open')
        p.evaluate("tool=>location.hash='#/tools/'+tool",tool)
        p.locator(SELECTOR[tool]).wait_for(state='attached',timeout=60000)
        settle()
        before=state()
        if table:
            start('edit-table')
            name=p.locator('#trTables input[data-table-name]').first
            value=name.input_value()+'_PROBE'
            name.fill(value)
            name.press('Tab')
            settle()
            expected_names=[row['name'] for row in before]
            expected_names[0]=value.upper()
            assert [row['name'] for row in state()]==expected_names
            start('toggle-table-view')
            toggle=p.locator('.tr-view-toggle')
            old=toggle.get_attribute('aria-pressed')
            toggle.click()
            assert toggle.get_attribute('aria-pressed')!=old
            toggle.click()
            settle()
            result['na'].extend(['node-drag','diagram-zoom','diagram-layout'])
        else:
            start('drag-edit')
            def stable_point():
                return p.evaluate(STABLE_POINT,[tool,NODE[tool]])
            point=stable_point()
            if not point:
                p.locator('[data-act=zoom-fit]').first.click()
                settle()
                result['events'][-1][0]='fit-before-drag'
                start('drag-edit')
                point=stable_point()
            assert point,'No accessible diagram target'
            x,y=point
            dx,dy=[b-a for a,b in zip(trajectory['from'],trajectory['to'])]
            p.mouse.move(x,y)
            result['dragTarget']=p.evaluate("""([x,y])=>{
              const el=document.elementFromPoint(x,y)
              return [x,y,el?.tagName,el?.getAttribute('class'),el?.closest('[data-col]')?.dataset.col]
            }""",point)
            p.mouse.down()
            try:
                p.mouse.move(x+dx,y+dy,steps=trajectory['steps'])
            finally:
                p.mouse.up()
            settle()
            assert before!=state(),'No model edit observed'
            for action in ['zoom-in','zoom-out']:
                start(action)
                scale=p.locator('#'+tool+'Zoom')
                initial=scale.evaluate("el=>el.querySelector('select')?.value??el.textContent")
                p.locator('[data-act='+action+']').first.click()
                p.wait_for_function("""async ([key,value])=>{
                  const el=document.querySelector('#'+key+'Zoom')
                  const read=()=>el.querySelector('select')?.value??el.textContent
                  let previous=value
                  for(let stable=0;stable<4;){
                    await new Promise(r=>requestAnimationFrame(r))
                    const current=read()
                    stable=current!==value&&current===previous?stable+1:0
                    previous=current
                  }
                  return true
                }""",arg=[tool,initial])
                settle()
            start('layout')
            p.locator('[data-act=layout]').first.click()
            if tool=='er':
                p.locator('.nk-layout-preview .nk-confirm').click()
                p.locator('.nk-layout-preview').wait_for(state='hidden')
            settle()
        check='[data-tr=done]' if table else '[data-tab=checks]'
        if exam:
            assert p.locator(check).count()==0
            result['na'].append('Exam validation')
        else:
            start('validate')
            p.locator(check).first.click()
            if table:
                p.locator('#trDone > *').first.wait_for()
            else:
                p.locator('#'+tool+'TabChecks').wait_for()
            settle()
        start('export')
        p.locator('.tr-exports summary' if table else '.dd-file-sum').first.click()
        p.locator('.nk-fly').first.wait_for()
        settle()
        start('export-menu')
        drill=p.locator('.nk-drill[aria-expanded=false]:visible')
        if not table and drill.count():
            drill.first.click()
        p.locator('[data-tr=download]' if table else '[data-act=export-json]').first.wait_for()
        settle()
        start('download')
        with p.expect_download() as waiting:
            p.locator('[data-tr=download]' if table else '[data-act=export-json]').first.click()
        download=waiting.value
        assert download.failure() is None
        payload=download.path().read_bytes()
        assert payload
        if not table:
            assert json.loads(payload)
        result['exportBytes']=len(payload)
        settle()
        start('save')
        p.keyboard.press('Control+s')
        p.wait_for_function("obs.save.some(([s])=>s==='saved')")
        p.locator('.nk-save-aurora').wait_for(state='detached')
        settle()
        expected=state()
        start('return')
        p.evaluate("location.hash='#/tools/projects'")
        p.locator('#sort').wait_for()
        p.go_back()
        p.locator(SELECTOR[tool]).wait_for(state='attached')
        settle()
        assert state()==expected,'Model changed across return'
        assert not result['errors']
        result['stage']='complete'
    finally:
        try:
            # A stalled renderer cannot service an unbounded page.evaluate in cleanup.
            failed=sys.exc_info()[0] is not None
            trace=p.wait_for_function('()=>window.obs',timeout=3000).json_value()
            result['trace']=trace
            result['timing']=p.wait_for_function(
                "()=>({timing:window[Symbol.for('nkdb.aurora.timing')]||null})",timeout=3000
            ).json_value()['timing']
            frames=trace['frames']
            for row in result['events']:
                if len(row)!=3:
                    continue
                name,a,b=row
                gaps=[y[1]-x[1] for x,y in zip(frames,frames[1:]) if y[1]>=a and x[1]<b]
                result['metrics'][name]=dict(durationMs=b-a,callbacks=len(gaps),
                    p95Ms=sorted(gaps)[math.ceil(len(gaps)*.95)-1] if gaps else None,
                    maxMs=max(gaps,default=None),over33=sum(v>33.3 for v in gaps),
                    longTasks=sum(t<b and t+d>a for t,d in trace['long']))
        except Exception as trace_error:
            result['traceFailure']=type(trace_error).__name__
            if not failed:
                raise
        finally:
            ctx.close()


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('output',type=Path)
    parser.add_argument('--standard',default='http://localhost:4174/')
    parser.add_argument('--exam',default='http://localhost:4519/')
    parser.add_argument('--rounds',type=int)
    parser.add_argument('--resume-from',type=Path,action='append',default=[],
                        help='Earlier result files from this build, in execution order. Keep failed observations.')
    parser.add_argument('--case',action='append',dest='cases',help='Repeat to select fixture filenames')
    args=parser.parse_args()
    manifest=json.loads((ROOT/'manifest.json').read_text(encoding='utf-8'))
    if args.cases:
        if set(args.cases)-{case['file'] for case in manifest['cases']}:
            parser.error('Unknown fixture filename')
        manifest['cases']=[case for case in manifest['cases'] if case['file'] in args.cases]
    trajectory=manifest['interaction']
    rounds=trajectory['repetitions'] if args.rounds is None else args.rounds
    if rounds<1:
        parser.error('Positive rounds required')
    bases=[args.standard.rstrip('/')+'/',args.exam.rstrip('/')+'/']
    for base in bases:
        parts=urlsplit(base)
        if parts.scheme!='http' or parts.hostname not in {'localhost','127.0.0.1'} or parts.username or parts.query or parts.fragment:
            parser.error('Local HTTP fixture servers required')
    order=[(i,case['file'],'exam' if e else 'standard') for i in range(rounds)
           for case in manifest['cases'] for e in (i%2,1-i%2)]
    previous=[]
    failures=0
    for path in args.resume_from:
        with path.open(encoding='utf-8') as stream:
            for line in stream:
                row=json.loads(line)
                key=(row['round'],row['case'],row['edition'])
                if len(previous)>=len(order) or order[len(previous)]!=key or type(row.get('ok')) is not bool:
                    parser.error('Resume inputs must be an unbroken prefix of the same suite')
                previous.append(key)
                failures+=int(not row['ok'])
    done=set(previous)
    with args.output.open('x',encoding='utf-8') as output,sync_playwright() as pw,pw.chromium.launch(channel='chrome') as browser:
        for i in range(rounds):
            for case in manifest['cases']:
                for edition in [i%2,1-i%2]:
                    if (i,case['file'],'exam' if edition else 'standard') in done:
                        continue
                    base=bases[edition]
                    result=dict(edition='exam' if edition else 'standard',case=case['file'],round=i,
                                chrome=browser.version,stage='fixture',errors=[],events=[],metrics={},na=[])
                    try:
                        if i==0:
                            replay(browser,base,case)
                        sample(browser,base,bool(edition),case,trajectory,result)
                        result['ok']=True
                    except Exception as exc:
                        failures+=1
                        result.update(ok=False,failure=type(exc).__name__,
                            lines=[f.lineno for f in traceback.extract_tb(exc.__traceback__) if f.filename==__file__])
                    print(json.dumps(result),file=output,flush=True)
                    print(result['case'],result['edition'],i,result['stage'],result['ok'],flush=True)
    raise SystemExit(int(failures>0))


if __name__=='__main__':
    main()
