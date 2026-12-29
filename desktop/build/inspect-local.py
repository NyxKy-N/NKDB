"""Read four local release artifacts in place. Does not install, execute or publish."""
import argparse
import hashlib
import json
from pathlib import Path
import plistlib
import tarfile
import unicodedata
import zipfile


def require(condition,reason):
    if not condition:raise ValueError(reason)


def checksum(file):
    digest=hashlib.sha256()
    with file.open('rb') as stream:
        for chunk in iter(lambda:stream.read(1<<20),b''):digest.update(chunk)
    return digest.hexdigest()


def inspect_mac(file,version):
    prefix=f'NKDB-{version}-macOS/'
    with zipfile.ZipFile(file) as archive:
        paths={unicodedata.normalize("NFC",entry.filename):entry for entry in archive.infolist()}
        require(len(paths)==len(archive.infolist()),'duplicate ZIP entry')
        for name in ('Installation Guide - English.pdf','安装使用手册 - 中文.pdf',
                     "Guida all'installazione - Italiano.pdf",f'NKDB-{version}.dmg'):
            require(paths[prefix+name].file_size>0,'empty guide or DMG')
        for name,identifier in [('NKDB','app.nkdb.desktop'),('NKDB Exam','app.nkdb.exam')]:
            base=prefix+name+'.app/Contents/'
            info=paths[base+'Info.plist']
            require(info.file_size<1<<20,'unexpected plist size')
            manifest=plistlib.loads(archive.read(info))
            require(manifest['CFBundleIdentifier']==identifier,'edition identifier')
            require(manifest['CFBundleShortVersionString']==version,'application version')
            exe=manifest['CFBundleExecutable']
            require(isinstance(exe,str) and exe and '/' not in exe and exe not in {'.','..'},'invalid bundle binary')
            executable=paths[base+'MacOS/'+exe]
            require(executable.file_size>0 and (executable.external_attr>>16)&0o111,'missing execute mode')
            require(paths[base+'Resources/reader/Electron.app/Contents/MacOS/Electron'].file_size>0,
                    'missing compatibility reader')


def inspect_image(file,version):
    with tarfile.open(file,'r:gz') as archive:
        def read(name):
            entry=archive.getmember(name)
            require(entry.isfile() and entry.size<=2<<20,'unexpected metadata')
            with archive.extractfile(entry) as stream:return json.load(stream)
        records=read('manifest.json')
        require(len(records)==1 and f'nkdb:{version}' in (records[0].get('RepoTags') or []),'Docker tag')
        config=read(records[0]['Config'])
        require(config['os']=='linux' and config['architecture']=='amd64','Docker target')
        require(config['config']['User']=='node','unexpected container user')
        require(config['config']['Cmd']==['node','/srv/server.cjs'],'unexpected Docker command')
        require(records[0]['Layers'] and all(archive.getmember(layer).isfile() for layer in records[0]['Layers']),
                'missing layer')


def inspect_setup(file):
    with file.open('rb') as stream:
        require(stream.read(2)==b'MZ','missing PE header')
        stream.seek(60)
        stream.seek(int.from_bytes(stream.read(4),'little'))
        require(stream.read(4)==b'PE\x00\x00','invalid PE file')
        stream.seek(0)
        require(b'NullsoftInst' in stream.read(8<<20),'missing NSIS header')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('folder',type=Path,help='Dedicated folder with the four local packages only')
    args=parser.parse_args()
    root=Path(__file__).resolve().parents[2]
    version=json.loads((root/'next/src-tauri/tauri.conf.json').read_text('utf-8'))['version']
    standard=f'NKDB-{version}-windows-x64-setup.exe'
    exam=f'NKDB-Exam-{version}-windows-x64-setup.exe'
    mac=f'NKDB-{version}-macOS-Universal.zip'
    docker=f'NKDB-{version}-docker-linux-amd64.tar.gz'
    paths={entry.name:entry for entry in args.folder.iterdir()}
    require(set(paths)=={standard,exam,mac,docker},'expected two installers, Universal ZIP and Docker only')
    require(all(p.is_file() and not p.is_symlink() for p in paths.values()),'expected regular files')
    inspect_setup(paths[standard])
    inspect_setup(paths[exam])
    inspect_mac(paths[mac],version)
    inspect_image(paths[docker],version)
    digests={k:dict(bytes=v.stat().st_size,sha256=checksum(v)) for k,v in sorted(paths.items())}
    require(digests[standard]['sha256']!=digests[exam]['sha256'],'identical installers')
    print(json.dumps(digests,indent=2))
