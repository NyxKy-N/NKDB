"""Instrument disposable copies of Tauri and prebuilt web assets, never a release.
Run on a fresh GitHub-hosted Mac. Usage: python3 desktop/build/mac-editor-native/run.py
--edition standard [--legacy /path/to/old/checkout]. Both checkouts need built next/dist
(or next/dist-exam). A native Rust toolchain is required. No Apple submission.
"""
from argparse import ArgumentParser
from contextlib import closing
import json
import os
from pathlib import Path
import plistlib
import secrets
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time
import zlib

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
TOOLS = ('er','noer','translater','ra')
# Limited to this test-only process. No arguments for paths or commands.
REPORT = r'''
#[tauri::command]
fn qa_editor(payload: String) -> String {
    use std::io::Write;
    assert_eq!(std::env::var("RUNNER_ENVIRONMENT").unwrap(),"github-hosted");
    let file = std::env::var_os("NKDB_EDITOR_REPORT").unwrap();
    let mut out = std::fs::OpenOptions::new().append(true).create(true).open(file).unwrap();
    writeln!(out,"{}",payload).unwrap();
    std::env::var("NKDB_EDITOR_PLAN").unwrap()
}
'''


def prepare(root, folder, edition, identifier):
    """The checkout remains untouched, including its build directory."""
    assets = 'dist-exam' if edition=='exam' else 'dist'
    native = folder/'src-tauri'
    shutil.copytree(root/'next/src-tauri',native,
                    ignore=shutil.ignore_patterns('target','gen','.git','tests','examples'))
    if (root/'next/geometry').is_dir():
        shutil.copytree(root/'next/geometry',folder/'geometry')
    shutil.copyfile(root/'next/electron-reader.cjs',folder/'electron-reader.cjs')
    shutil.copytree(root/'next'/assets,folder/assets)
    index=folder/assets/'index.html'
    html=index.read_text('utf8')
    assert html.count('<head>')==1
    index.write_text(html.replace('<head>','<head><script src="/qa-editor.js"></script>'),'utf8')
    shutil.copyfile(HERE/'driver.js',folder/assets/'qa-editor.js')
    lib=native/'src/lib.rs'
    code=lib.read_text('utf-8-sig')
    assert 'workspace::workspace_load,' in code
    lib.write_text(code.replace('workspace::workspace_load,','qa_editor, workspace::workspace_load,')+REPORT,'utf8')
    config=native/'tauri.conf.json'
    conf=json.loads(config.read_text('utf-8-sig'))
    conf['identifier']=identifier
    conf['build']={'frontendDist':'../'+assets}
    conf['bundle']={'active':False,'resources':[],'icon':conf['bundle']['icon']}
    conf['productName']='NKDB Editor QA'
    config.write_text(json.dumps(conf),'utf8')
    return native


def build(root,folder,edition,identifier,target):
    native=prepare(root,folder,edition,identifier)
    # Share compiled dependencies, but force the application crate (which embeds
    # index.html) to use the current source path and bundle identifier.
    env=dict(os.environ,CARGO_TARGET_DIR=str(target),CARGO_PROFILE_DEV_DEBUG='0',
             TAURI_CONFIG=json.dumps({'identifier':identifier,'build':{'frontendDist':
                '../dist-exam' if edition=='exam' else '../dist'}}))
    subprocess.run(['cargo','build','--quiet','--locked','--features','tauri/custom-protocol',
                    '--bin','app'],cwd=native,env=env,check=True)
    app=folder/'NKDB Editor QA.app/Contents'
    binary=app/'MacOS/app'
    binary.parent.mkdir(parents=True)
    shutil.copy2(target/'debug/app',binary)
    (app/'Info.plist').write_bytes(plistlib.dumps({
        'CFBundleIdentifier':identifier,'CFBundleExecutable':'app','CFBundlePackageType':'APPL',
        'CFBundleName':'NKDB Editor QA','CFBundleVersion':'1','NSHighResolutionCapable':True,
    }))
    return binary


def snapshot(db):
    assert db.is_file()
    with closing(sqlite3.connect(db.as_uri()+'?mode=ro',uri=True)) as conn:
        assert conn.execute('PRAGMA integrity_check').fetchall()==[('ok',)]
        result={}
        for key,text in conn.execute('SELECT key,value FROM records WHERE value IS NOT NULL'):
            if text.startswith('!nkdb-delta-v1!'):
                body,crc=conn.execute('SELECT body,crc FROM delta_base WHERE key=?',(key,)).fetchone()
                assert zlib.crc32(body)==crc
                left,right,checksum,insert=json.loads(text.removeprefix('!nkdb-delta-v1!'))
                assert left+right<=len(body)
                full=body[:left]+bytes(insert)+body[len(body)-right:]
                assert zlib.crc32(full)==checksum
                text=full.decode()
            result[key]=text
        return result


def verify(db,pid,expected):
    records=snapshot(db)
    for tool in TOOLS:
        path='designerdb:v1:draft:'+tool+('' if pid=='local' else ':'+pid)
        data=json.loads(records[path])['data']
        if tool=='translater': row=data['tables'][-1]
        elif tool=='er': row=data['model']['entities'][-1]
        elif tool=='ra': row=data['model']['root']
        else:
            row=data['model']['collections'][-1]
            for field in row['fields']:
                if field.get('ref') is None: field['ref']=''
        assert row==expected[tool], ('SQLite mismatch',tool,pid)
    print('PASS SQLite integrity and all four committed models',pid,flush=True)
    return records


def step(binary,mode,generation,offset=64,pid=None):
    plan=dict(mode=mode,generation=generation,offset=offset,pid=pid)
    print('Starting',binary.parents[3].name,plan,flush=True)
    out=binary.parents[3]/(secrets.token_hex(8)+'.jsonl')
    env=dict(os.environ,NKDB_EDITOR_PLAN=json.dumps(plan),NKDB_EDITOR_REPORT=str(out))
    proc=subprocess.Popen([binary],env=env)
    try:
        until=time.monotonic()+210
        count=0
        while time.monotonic()<until:
            assert proc.poll() is None, ('early exit',proc.returncode)
            if out.exists():
                lines=out.read_text('utf8').split('\n')[:-1]
                for line in lines[count:]:
                    data=json.loads(line)
                    count+=1
                    if data['event']=='done':
                        print('PASS',mode,generation,flush=True)
                        return data
                    print(data,flush=True)
                    assert data['event']!='failed', data
            time.sleep(.2)
        raise TimeoutError(plan)
    finally:
        if proc.poll() is None:
            proc.terminate()
            proc.wait(timeout=20)


def exercise(current,old,db):
    def reopen(app,state,generation,pid):
        reopened=step(app,'open',generation,pid=pid)
        assert reopened['rows']==state, ('reopen',generation)
        return verify(db,pid,state)

    def edited(app,generation,offset,pid=None):
        data=step(app,'edit',generation,offset,pid)
        state=data['rows']
        records=verify(db,data['pid'],state)
        history=json.loads(records['file:'+data['pid']+'/history'])
        assert history['rows'], 'No checkpoint'
        reopen(app,state,generation,data['pid'])
        return data['pid'],state

    pid,first=edited(old or current,'Original',64)
    revised=None
    copies=[]
    for n in range(2 if old else 1):
        tag='Revised'+str(n)
        _,revised=edited(current,tag,-64,pid)
        if old:
            reopen(old,revised,tag,pid)
            legacy='Legacy'+str(n)
            _,changed=edited(old,legacy,64,pid)
            before=reopen(current,changed,legacy,pid)
            copy=step(current,'rollback',tag,pid=pid)['copy']
            assert copy!=pid
            copies.append((revised,tag,copy))
            verify(db,copy,revised)
            after=verify(db,pid,changed)
            assert before['file:'+pid+'/history']==after['file:'+pid+'/history']
            reopen(current,revised,tag,copy)
            reopen(current,changed,legacy,pid)
    before=snapshot(db)
    copy=step(current,'copy','Original',pid=pid)['copy']
    assert copy!=pid
    verify(db,copy,first)
    after=snapshot(db)
    assert before['file:'+pid+'/history']==after['file:'+pid+'/history']
    reopen(current,first,'Original',copy)
    for rows,generation,recovered in copies:
        reopen(current,rows,generation,recovered)
    reopen(current,changed if old else revised,legacy if old else tag,pid)
    print('PASS four native editors, independent recovery copies and preserved live history')


def main():
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('--edition',choices=['standard','exam'],default='standard')
    parser.add_argument('--legacy',type=Path)
    args=parser.parse_args()
    if not __debug__ or sys.platform!='darwin' or os.environ.get('RUNNER_ENVIRONMENT')!='github-hosted' or os.environ.get('GITHUB_ACTIONS')!='true':
        raise SystemExit('Requires assertions and a disposable GitHub-hosted Mac')
    temp=Path(os.environ['RUNNER_TEMP']).resolve(strict=True)
    if os.getuid()==0 or temp.is_relative_to(ROOT) or ROOT.is_relative_to(temp):
        raise SystemExit('Need an independent hosted runner temporary directory')
    appid='app.nkdb.smoke.'+args.edition+'.qa'+secrets.token_hex(8)
    base=Path.home()/'Library/Application Support'
    db=base/appid/'workspace.sqlite3'
    if any(os.path.lexists(base/p) for p in (appid,'NKDB','NKDB Exam','deepDB','deepDB Clean')):
        raise SystemExit('Refusing to access an existing user profile')
    with tempfile.TemporaryDirectory(dir=temp,prefix='nkdb-ui-') as tmp:
        stage=Path(tmp)
        latest=build(ROOT,stage/'current',args.edition,appid,stage/'target')
        old=build(args.legacy.resolve(),stage/'legacy',args.edition,appid,stage/'target') if args.legacy else None
        exercise(latest,old,db)


if __name__=='__main__':
    main()
