"""Exercise the unmodified installed NKDB .app with native Mac clicks and keystrokes.

Only the hosted macOS 26, 1024 x 674 desktop is supported. Input is restricted
to the NKDB process and the SQLite connection is read-only. Never submit to Apple.
"""
from pathlib import Path
import json
import os
import runpy
import subprocess
import sys
import tempfile
import time
import traceback

HERE = Path(__file__).resolve().parent
upgrade = runpy.run_path(str(HERE/'test-mac-upgrade.py'))
snapshot = runpy.run_path(str(HERE/'mac-editor-native/run.py'))['snapshot']
MacUI = runpy.run_path(str(HERE/'mac-ui.py'))['MacUI']
tools = {
    'er': ('designer', (478,84), (490,340), 397, 'Airport'),
    'noer': ('noer', (329,84), (512,344), 272, 'Passenger'),
    'ra': ('designqt', (510,387), (155,181), 338, 'Departure'),
    'translater': ('translater', (875,338), None, 420, 'Booking'),
}
DB = Path.home()/'Library/Application Support'/'app.nkdb.desktop/workspace.sqlite3'
TITLE = 28


def wait(fn,timeout=12):
    until=time.monotonic()+timeout
    while time.monotonic()<until:
        value=fn()
        if value:
            return value
        time.sleep(.25)
    raise TimeoutError('No matching UI or data change')


def shot(ui,name):
    f=ui.screenshot(name)
    return f


def texts(ui,name):
    values=ui.ocr()
    (ui.out/(name+'.json')).write_text(json.dumps(values,indent=2))
    print(name,[v['text'] for v in values][:42],flush=True)
    return values


def input_text(ui,text):
    ui.key('cmd+a')
    ui.type(text)
    ui.key('tab')


def navigate(ui,route):
    ui.key('escape')
    ui.click(524,55)
    ui.key('cmd+k')
    time.sleep(.45)
    command=tools[route][0] if route in tools else route
    ui.type(command)
    time.sleep(.4)
    shot(ui,route+'-palette')
    ui.key('enter')
    time.sleep(1.3)
    shot(ui,route+'-screen')
    return texts(ui,route+'-screen')


def projects(ui):
    # The landing page is a separate document. Focusing it intercepts the
    # application command palette, so use its actual navigation link.
    initial=texts(ui,'landing')
    for row in initial:
        if row['text'].lower()=='decline':
            ui.click(row['x'],row['y'])
            time.sleep(.5)
            break
    if any('my workspace' in row['text'].lower() for row in initial):
        return
    ui.click(802,41+TITLE)
    time.sleep(1.3)
    shot(ui,'projects-initial')
    texts(ui,'projects-initial')


def record(key,pid='local'):
    records=snapshot(DB)
    path='designerdb:v1:draft:'+key+('' if pid=='local' else ':'+pid)
    raw=records.get(path)
    if not raw:
        return None
    data=json.loads(raw)['data']
    if key=='translater':return next((r for r in data['tables'] if r['name']),None)
    if key=='ra':return data['model']['root']
    items=data['model']['entities' if key=='er' else 'collections']
    return items[0] if items else None


def history():
    return json.loads(snapshot(DB).get('file:local/history','{"rows":[]}'))['rows']


def edit(ui,tool):
    _,(ax,ay),node,fy,value=tools[tool]
    labels=navigate(ui,tool)
    label={'er':'entity','noer':'collection','ra':'relation','translater':'table'}[tool]
    choice=next((v for v in labels if v['text'].strip().lower().lstrip('+ ').strip()==label),None)
    if choice:
        ax,ay=choice['x'],choice['y']-TITLE
    if node or not any(v['text'].lower()=='table name' for v in labels):
        ui.click(ax,ay+TITLE)
    time.sleep(.7)
    shot(ui,tool+'-add')
    if node:
        x,y=node
        ui.drag(x,y+TITLE,x+64,y+TITLE+34)
        time.sleep(.5)
        shot(ui,tool+'-moved')
        ui.click(994,145+TITLE)
        time.sleep(.7)
        shot(ui,tool+'-inspect')
        controls=texts(ui,tool+'-inspect')
        heading={'er':'name','noer':'collection name','ra':'table name'}[tool]
        title=next((v for v in controls if v['x']>675 and v['text'].lower()==heading),None)
        ui.click(812,title['y']+33 if title else {'er':414,'noer':280,'ra':342}[tool])
        input_text(ui,value)
        ui.key('escape')
    else:
        controls=texts(ui,tool+'-table')
        table_y=next((v['y'] for v in controls if v['text'].lower()=='table name'),407)
        attr_y=next((v['y'] for v in controls if 'add attributes' in v['text'].lower()),514)
        ui.click(196,table_y)
        input_text(ui,value)
        ui.click(196,attr_y)
        ui.type('ticket')
        ui.key('enter')
        ui.key('escape')
    time.sleep(.5)
    shot(ui,tool+'-edited')
    before=len(history())
    ui.key('cmd+s')
    time.sleep(.9)
    shot(ui,tool+'-saved')
    print('After save',tool,record(tool),'history',len(history()),flush=True)
    wait(lambda:len(history())>before and record(tool) and record(tool)['name'].lower()==value.lower(),5)
    row=record(tool)
    if tool=='translater':
        assert any(c['name'].lower()=='ticket' for c in row['attrs']),row
    else:
        assert row['x']>{'er':350,'noer':324,'ra':0}[tool],row
    print('PASS native edit, drag/table change and save',tool,flush=True)
    return row


def locate(ui,label,where,steps):
    for i in range(steps):
        shot(ui,where+str(i))
        for item in texts(ui,where+str(i)):
            if label in item['text'].lower():
                return item
        ui.call('scroll',where=='versions' and 305 or 420,472,-170)
        time.sleep(.6)
    raise RuntimeError('Missing '+label)


def recover(ui,rows):
    navigate(ui,'projects')
    for section,label in [('card','save history'),('versions','restore as copy')]:
        item=locate(ui,label,section,10)
        ui.click(item['x'],item['y'])
        time.sleep(.65)
    shot(ui,'restore-dialog')
    ui.key('cmd+a')
    ui.type('RecoveredTest')
    ui.key('enter')
    time.sleep(.8)
    shot(ui,'restore-complete')
    def find():
        return next((r['id'] for r in json.loads(snapshot(DB)['deepdb:2:projects'])
                    if r['name']=='RecoveredTest'),None)
    copy=wait(find)
    assert copy!='local'
    for tool,row in rows.items():
        assert record(tool,'local')==row,(tool,'source')
        assert record(tool,copy)==row,(tool,'copy',record(tool,copy),row)
    print('PASS native independent restore',copy,flush=True)
    return copy


def run(archive):
    assert __debug__ and sys.platform=='darwin' and os.environ.get('RUNNER_ENVIRONMENT')=='github-hosted'
    upgrade['disposable_account'](None)
    out=Path(os.environ['RUNNER_TEMP'])/'mac-ui'
    out.mkdir()
    with tempfile.TemporaryDirectory(prefix='nkdb-ui-',dir=out.parent) as temp:
        folder=Path(temp)
        with upgrade['mounted'](archive.resolve(),folder/'verify','5') as (volume,version):
            apps=folder/'Applications'
            apps.mkdir()
            upgrade['run']('ditto',volume/'NKDB.app',apps/'NKDB.app')
            binary=upgrade['verify'](apps,'NKDB',version)
            # Seed welcome and tour settings only, never touch a project row.
            seed=folder/'mac-theme.swift'
            seed.write_text((HERE/seed.name).read_text().replace('localStorage.setItem(key,v);',"""
              localStorage.setItem(key,v);
              localStorage.setItem('nkdb:welcome:4','seen');
              localStorage.setItem('nkdb:workspace-tour:1','done');
              localStorage.setItem('designerdb:v1:lang','en');
            """))
            upgrade['fixture_theme'].__globals__['__file__']=str(folder/'setup.py')
            os.environ['NKDB_MAC_WINDOW']='1'
            upgrade['fixture_theme']('NKDB',False)
            rows={}
            errors=[]
            for n in range(2):
                proc=subprocess.Popen([binary])
                ui=MacUI(proc.pid,out)
                try:
                    info=ui.probe()
                    print('Native',info,flush=True)
                    assert info['events']
                    if not n:
                        # Only the editing pass uses fixed window coordinates.
                        assert (info['width'],info['height'])==(1024,674)
                    wait(lambda:DB.exists() and ui.screenshot('home').stat().st_size>20000,45)
                    time.sleep(1.5)
                    shot(ui,'start'+str(n))
                    if n:
                        for tool,row in rows.items():
                            assert record(tool)==row and record(tool,copy)==row
                        print('PASS committed native documents intact after restart',flush=True)
                        break
                    projects(ui)
                    for tool in tools:
                        try:
                            rows[tool]=edit(ui,tool)
                        except Exception:
                            shot(ui,tool+'-failed')
                            traceback.print_exc()
                            errors.append(tool)
                    if errors:
                        raise AssertionError(errors)
                    copy=recover(ui,rows)
                finally:
                    if proc.poll() is None:
                        proc.terminate()
                        proc.wait(timeout=20)


if __name__=='__main__':
    run(Path(sys.argv[1]))
