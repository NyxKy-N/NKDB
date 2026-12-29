"""Accelerated lifecycle probe. Only synthetic projects, never a user profile."""
import json, os, tempfile, time
from pathlib import Path
from playwright.sync_api import sync_playwright

probe = """()=>{
 const live={},total={}
 window.audit=()=>({live:{...live},total:{...total}})
 for(const type of ['Buffer','Texture','Program','Shader','Framebuffer','Renderbuffer','VertexArray']){
   const p=WebGL2RenderingContext.prototype, create=p['create'+type], drop=p['delete'+type]
   const objects=new WeakSet()
   live[type]=total[type]=0
   p['create'+type]=function(...a){
     const x=create.apply(this,a)
     if(x){objects.add(x);live[type]++;total[type]++}
     return x
   }
   p['delete'+type]=function(x){
     const result=drop.call(this,x)
     if(objects.delete(x))live[type]--
     return result
   }
 }
 localStorage.setItem('nkdb.performance.v1','fast')
}"""

def snapshot(cd, folder, name):
    path=folder/(name+'.heapsnapshot')
    with path.open('w',encoding='utf8') as stream:
        def write(data):
            stream.write(data['chunk'])
        cd.on('HeapProfiler.addHeapSnapshotChunk',write)
        try:
            cd.send('HeapProfiler.takeHeapSnapshot',{'reportProgress':False})
        finally:
            cd.remove_listener('HeapProfiler.addHeapSnapshotChunk',write)
    return path

def counts(path):
    from collections import Counter
    data=json.loads(path.read_text(encoding='utf8'))
    fields=data['snapshot']['meta']['node_fields']
    nodes=data['nodes']
    names=data['strings']
    return Counter(names[nodes[i]] for i in range(fields.index('name'),len(nodes),len(fields))
                   if nodes[i-fields.index('name')+fields.index('type')]==data['snapshot']['meta']['node_types'][0].index('object'))

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',args=['--enable-precise-memory-info'])
    page=browser.new_page(service_workers='block',viewport={'width':1500,'height':920})
    page.set_default_timeout(10000)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.add_init_script('('+probe+')()')
    page.goto(os.environ['TEST_URL']+'#/about')
    page.wait_for_selector('.release-page')
    page.evaluate("""()=>{
      const entities=Array.from({length:450},(_,i)=>({id:'e'+i,name:'E'+i,x:180*(i%20),y:145*Math.floor(i/20),
        attributes:[{id:'a'+i,name:'value'}],fks:[]}))
      if(!WS.save('er',{model:{name:'Leak probe',entities,relationships:[],isas:[]},view:{x:50,y:45,s:.20}}))throw Error('save')
    }""")
    cd=page.context.new_cdp_session(page)
    cd.send('HeapProfiler.enable')
    def cycle():
        for route,target in [('er','#erCanvas'),('translater','#trSrc'),('noer','#noerCanvas'),('ra','#raCanvas'),('projects','#sort')]:
            page.evaluate("r=>{location.hash='#/tools/'+r}",route)
            page.wait_for_function('q=>!!document.querySelector(q)',arg=target).dispose()
            page.evaluate("()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))")
        page.wait_for_timeout(500)
        cd.send('Runtime.discardConsoleEntries')
        cd.send('HeapProfiler.collectGarbage')
        page.wait_for_timeout(100)
        cd.send('HeapProfiler.collectGarbage')
        stats=cd.send('Memory.getDOMCounters')
        stats.update(heap=cd.send('Runtime.getHeapUsage')['usedSize'], workers=len(page.workers),
                     gpu=page.evaluate('audit()'))
        print(json.dumps(stats),flush=True)
        return stats
    cycle()
    start=cycle()
    folder=Path(tempfile.mkdtemp(prefix='nkdb-retention-'))
    first=snapshot(cd,folder,'warm')
    rows=[start]+[cycle() for _ in range(4)]
    end=rows[-1]
    flags=[]
    for field,tolerance in dict(heap=1500000,nodes=100,jsEventListeners=15,documents=0,workers=0).items():
        if min(x[field] for x in rows[-2:])>start[field]+tolerance:
            flags.append(field)
    for key,n in end['gpu']['live'].items():
        if n>start['gpu']['live'][key]:
            flags.append(key)
    if flags or os.getenv('NKDB_COMPARE_HEAP'):
        last=snapshot(cd,folder,'end')
        print('Snapshots',folder,'growth',(counts(last)-counts(first)).most_common(15))
        if flags:
            from heap_paths import paths
            paths(folder)
    else:
        first.unlink()
        folder.rmdir()
    browser.close()
    assert not errors,errors
    assert not flags,flags
    print('PASS retention', 'GPU exercised' if end['gpu']['total']['Buffer'] else 'GPU unverified')
