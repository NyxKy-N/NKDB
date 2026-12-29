"""Chrome AX + geometry inventory. Isolated browser contexts, no project mutations."""
import json
import os
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

ROUTES = {
    'about': '.release-page', 'changelog': '.release-filters',
    'projects': '#sort', 'report': '#cover', 'er': '#erCanvas',
    'translater': '#trSrc', 'noer': '#noerCanvas', 'ra': '#raCanvas',
    'settings': '.workspace-prefs #nickname', 'home': '#nk-landing'
}
INSPECT = r"""async () => {
    const frame=()=>new Promise(r=>requestAnimationFrame(r))
    await document.fonts.ready; await frame(); await frame()
    const rows=[]
    const selector='a[href],button,input:not([type=hidden]),textarea,select,summary,[role=button],[role=tab],[role=switch],[role=checkbox],[role=menuitem]'
    for(const el of document.querySelectorAll(selector)){
        if(document.querySelector('dialog:modal')&&!el.closest('dialog:modal'))continue
        if(el.closest('[inert],[hidden],svg,canvas,[data-node],[data-attr-node],#erNodes,#erAttrNodes,.er-edge,.nk-motion-clone')) continue
        if(!el.checkVisibility({opacityProperty:true,visibilityProperty:true}))continue
        const rect=el.getBoundingClientRect()
        if(rect.width<2||rect.height<2)continue
        const name=el.id?'#'+el.id:el.localName+['data-act','data-do','data-board','data-tab','data-tr','data-pref','type','class'].filter(k=>el.hasAttribute(k)).slice(0,2).map(k=>'['+k+'='+el.getAttribute(k)+']').join('')
        const issues=[]
        const disabled=el.matches(':disabled,[aria-disabled=true]')
        const roving=el.closest('[role=tablist],[role=menu],[role=listbox],[role=radiogroup],[role=toolbar]')
        if(!disabled && el.tabIndex<0 && !roving)issues.push('not-tabbable')
        if(!disabled && el.tabIndex>0)issues.push('positive-tabindex')
        if(!disabled && el.closest('[aria-hidden=true]') && el.tabIndex>=0)issues.push('focusable-aria-hidden')
        const s=getComputedStyle(el)
        if(el.matches('button,summary,a')&&el.clientWidth>0&&el.scrollWidth>el.clientWidth+3&&
           ['hidden','clip'].includes(s.overflowX)&&s.textOverflow!=='ellipsis')issues.push('label-clipped')
        let scrollable=false
        for(let parent=el.parentElement;parent;parent=parent.parentElement){
            const style=getComputedStyle(parent)
            if(['auto','scroll'].includes(style.overflowX)&&parent.scrollWidth>parent.clientWidth){scrollable=true;break}
            if(['hidden','clip'].includes(style.overflowX)){
                const box=parent.getBoundingClientRect()
                if(rect.right<=box.left||rect.left>=box.right){scrollable=true;break}
            }
        }
        if(!scrollable && (rect.left < -3||rect.right>innerWidth+3) && rect.bottom>0 && rect.top<innerHeight)issues.push('viewport-horizontal')
        el.setAttribute('data-audit41',rows.length)
        rows.push({name,disabled,issues,tab:el.tabIndex})
    }
    return {rows,lang:document.documentElement.lang.split('-')[0],overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth)}
}"""


def inspect(cdp, frame, route, language, width):
    sample = frame.evaluate(INSPECT)
    rows = sample['rows']
    issues = []
    try:
        # Use the browser's computed accessible name, including native labels,
        # aria-labelledby, SVG title, image alt, placeholder and hidden text.
        fid = cdp.send('Page.getFrameTree')['frameTree']
        if frame.parent_frame:
            fid = next(x for x in fid['childFrames'] if x['frame']['url']==frame.url)
        root = cdp.send('DOM.getDocument', {'depth':-1, 'pierce':True})['root']
        ax = cdp.send('Accessibility.getFullAXTree', {'frameId':fid['frame']['id']})
        by_id = {n['backendDOMNodeId']:n for n in ax['nodes'] if 'backendDOMNodeId' in n}
        stack = [root]
        seen = set()
        while stack:
            node = stack.pop()
            stack.extend(node.get('children',[]))
            if 'contentDocument' in node:
                stack.append(node['contentDocument'])
            raw = node.get('attributes',[])
            attrs = dict(zip(raw[::2],raw[1::2]))
            if 'data-audit41' not in attrs:
                continue
            index = int(attrs['data-audit41'])
            row = rows[index]
            seen.add(index)
            control = by_id.get(node['backendNodeId'])
            if not control or control.get('ignored'):
                if not row['disabled'] and row['tab']>=0:
                    row['issues'].append('missing-ax-node')
                continue
            label = control.get('name',{}).get('value','').strip()
            row['label'] = label[:80]
            if not label:
                row['issues'].append('unnamed')
            if not row['disabled'] and row['tab']>=0 and not any(
                p['name']=='focusable' and p['value']['value'] for p in control.get('properties',[])
            ):
                row['issues'].append('not-focusable')
        if len(seen)!=len(rows) or not rows:
            issues.append({'issue':'incomplete-inspection','matched':len(seen),'expected':len(rows)})
    finally:
        frame.evaluate("document.querySelectorAll('[data-audit41]').forEach(n=>n.removeAttribute('data-audit41'))")
    if sample['lang']!=language:
        issues.append({'issue':'language','actual':sample['lang']})
    if sample['overflow']>2:
        issues.append({'issue':'document-overflow','px':sample['overflow']})
    for i, row in enumerate(rows):
        if row['issues']:
            issues.append(dict(index=i,**row))
    return dict(route=route,language=language,width=width,count=len(rows),
                tabbable=sum(r['tab']>=0 and not r['disabled'] for r in rows),issues=issues)


results = []
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    for language in ('en','it','zh'):
        page=browser.new_page(viewport=dict(width=1440,height=900),service_workers='block',reduced_motion='reduce')
        page.set_default_timeout(6000)
        page.add_init_script(f"localStorage.setItem('designerdb:v1:lang','{language}')")
        cdp=page.context.new_cdp_session(page)
        errors=[]
        def capture_error(error):
            message=(error.stack or str(error))[:320]
            if message not in errors:
                errors.append(message)
        page.on('pageerror',capture_error)
        for route,selector in ROUTES.items():
            try:
                path='' if route=='home' else route if route in ['about','changelog'] else 'tools/'+route
                page.goto(os.environ['TEST_URL']+'#/'+path,wait_until='domcontentloaded')
                page.locator(selector).first.wait_for(state='attached')
                frame=page.main_frame
                if route=='home':
                    # The modal makes the whole landing frame inert in the accessibility tree.
                    page.locator('#nk-welcome footer button:last-child').click()
                    page.frame_locator(selector).locator('header select').wait_for(state='attached')
                    frame=page.locator(selector).element_handle().content_frame()
                for w,h in ((1440,900),(527,1224)):
                    page.set_viewport_size(dict(width=w,height=h))
                    results.append(inspect(cdp,frame,route,language,w))
            except Exception as exc:
                results.append(dict(route=route,language=language,count=0,issues=[{'error':str(exc)[:280]}]))
            if errors:
                results[-1]['issues'].append({'pageErrors':errors[:]})
                errors.clear()
            page.set_viewport_size(dict(width=1440,height=900))
            if route=='settings':
                page.keyboard.press('Escape')
        page.close()
    browser.close()
target=Path(os.environ.get('NKDB_CONTROLS_REPORT',Path(tempfile.gettempdir())/'nkdb-controls41.json'))
target.write_text(json.dumps(results,ensure_ascii=False,indent=2),encoding='utf-8')
findings=sum(len(r['issues']) for r in results)
print(sum(r['count'] for r in results),'control observations;',findings,'findings;',target)
for row in results:
    if row['issues']:
        print(json.dumps(row,ensure_ascii=True))
if findings:
    raise SystemExit(1)
