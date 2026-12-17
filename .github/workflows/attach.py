"""Verify every staged binary before swapping assets on a refreshed release."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import uuid

tag=os.environ["RELEASE_TAG"]
assert re.fullmatch(r'v\d+\.\d+\.\d+',tag)
repo=os.environ['GH_REPO']
version=tag[1:]
assert json.loads(Path('desktop/package.json').read_text())['version']==version
prefix='NKDB-'+version
names=[prefix+'-windows-x64-setup.exe','NKDB-Exam-'+version+'-windows-x64-setup.exe',
       prefix+'-docker-linux-amd64.tar.gz',prefix+'-macOS-Universal.zip',
       prefix+'-windows-x64-setup.exe.blockmap','latest.yml']
assert set(p.name for p in Path("out").iterdir())==set(names)
def api(path,method="GET",*args):
    raw=subprocess.check_output(['gh','api','-X',method,'repos/'+repo+'/releases'+path,*args])
    return json.loads(raw) if raw else None

release=next(r for r in api('?per_page=100') if r['tag_name']==tag)
refresh=os.environ.get('REFRESH')=='true'
assert refresh != release['draft']
if refresh:
    assert os.environ['GITHUB_REF']=='refs/heads/main'
    assert api('/latest')['id']==release['id'] and not release.get('immutable')
rid='/'+str(release['id'])
def assets():
    return {f['name']:f for f in api(rid)['assets']}
def rename(asset,name):
    api('/assets/'+str(asset['id']),'PATCH','-f','name='+name)
def delete(asset):
    api('/assets/'+str(asset['id']),'DELETE')

old=assets()
assert set(old).issubset(names)
suffix='-'+uuid.uuid4().hex[:12]
pending={}
moved=[]
installed=[]
digests={}
try:
    for name in names:
        file=Path('out',name)
        with file.open('rb') as f:
            digests[name]='sha256:'+hashlib.file_digest(f,'sha256').hexdigest()
        if name in old and digests[name]==old[name]['digest']:continue
        temporary=name+suffix if name in old else name
        file=file.rename(file.with_name(temporary))
        subprocess.run(['gh','release','upload',tag,str(file)],check=True)
        asset=assets()[temporary]
        pending[name]=asset
        assert asset['digest']==digests[name] and asset['size']==file.stat().st_size
    for name,asset in pending.items():
        if name not in old:continue
        rename(old[name],name+'-previous'+suffix)
        moved.append(name)
        rename(asset,name)
        installed.append(name)
    current=assets()
    assert all(current[name]['digest']==digests[name] for name in names)
except Exception:
    for name in reversed(installed):rename(pending[name],name+suffix)
    for name in moved:rename(old[name],name)
    for asset in pending.values():delete(asset)
    raise
for name in moved:delete(old[name])
assert set(assets())==set(names)
print('Verified',digests)
