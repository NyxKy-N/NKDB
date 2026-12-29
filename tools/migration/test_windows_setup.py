"""Verify Windows installer UI, association ownership and retained workspaces.

Run on an idle Windows test machine with Sandboxie Plus and WebView2.
All registry writes and installations occur inside a fresh isolated box.
"""
import argparse
import ctypes
from ctypes import wintypes as w
import os
from pathlib import Path
import re
import subprocess
import time
import uuid

from playwright.sync_api import sync_playwright
from test_windows_installed import Installation, records, run, wait_for
from test_legacy_roundtrip import SEED, compare, database


if os.name=='nt':
    user = ctypes.WinDLL('user32', use_last_error=True)
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.OpenProcess.restype = w.HANDLE
    kernel.CloseHandle.argtypes = [w.HANDLE]
    kernel.QueryFullProcessImageNameW.argtypes = [w.HANDLE, w.DWORD, w.LPWSTR, ctypes.POINTER(w.DWORD)]
    callback = ctypes.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)


def image(hwnd):
    pid = w.DWORD()
    user.GetWindowThreadProcessId(hwnd,ctypes.byref(pid))
    handle = kernel.OpenProcess(0x1000,False,pid)
    if handle:
        try:
            path = ctypes.create_unicode_buffer(32768)
            n = w.DWORD(len(path))
            if kernel.QueryFullProcessImageNameW(handle,0,path,ctypes.byref(n)):
                return Path(path.value)
        finally:
            kernel.CloseHandle(handle)


def controls(parent=None):
    result = []
    def collect(hwnd,_):
        result.append(hwnd)
        return True
    if parent is None:
        user.EnumWindows(callback(collect),0)
    else:
        user.EnumChildWindows(parent,callback(collect),0)
    return result


def classname(hwnd):
    name = ctypes.create_unicode_buffer(128)
    user.GetClassNameW(hwnd,name,len(name))
    return name.value


def message(hwnd,code,arg=0,buf=None):
    result = ctypes.c_size_t()
    if not user.SendMessageTimeoutW(hwnd,code,arg,buf,2,3000,ctypes.byref(result)):
        raise RuntimeError(('Dialog unavailable',code,ctypes.get_last_error()))
    return result.value


def caption(hwnd):
    buf = ctypes.create_unicode_buffer(1024)
    message(hwnd,13,len(buf),buf)
    return buf.value


def state(*executables):
    for window in controls():
        if classname(window)!='#32770' or not user.IsWindowEnabled(window) or image(window) not in executables:
            continue
        dialog = {}
        for hwnd in controls(window):
            kind = classname(hwnd)
            if kind not in ('Button','Edit','ComboBox','Static') or not user.GetWindowLongW(hwnd,-16)&0x10000000:
                continue
            text = caption(hwnd)
            style = user.GetWindowLongW(hwnd,-16)&15
            dialog[hwnd] = (kind,user.GetDlgCtrlID(hwnd),style,text,bool(user.IsWindowEnabled(hwnd)))
        return window,dialog


def wizard(host,setup=None,cancel=False,upgrade=False):
    # NSIS _?= keeps the uninstaller in the test directory so all messages
    # can be restricted to the exact executable owned by this test.
    uninstall = setup is None
    if host.dest.exists():
        raise RuntimeError('Unexpected host directory')
    if uninstall:
        host.wait_image(host.exe)
        executable = host.dest/'uninstall.exe'
        if not host.virtual(executable).exists():
            raise RuntimeError('No isolated uninstaller')
        args = ['_?='+str(host.dest)]
    else:
        executable = host.base/'wizard.exe'
        if not executable.exists():
            import shutil
            shutil.copyfile(setup,executable)
        args = ['/NS','/D='+str(host.dest)]
    identities = (executable,host.virtual(executable))
    process = subprocess.Popen([*host.start,executable,*args],creationflags=subprocess.CREATE_NO_WINDOW)
    previous = None
    checked = False
    upgraded = False
    deadline = time.monotonic()+210
    while process.poll() is None:
        if time.monotonic()>deadline:
            raise TimeoutError(('Installer did not complete',previous))
        time.sleep(.25)
        page = state(*identities)
        if not page:
            continue
        window,dialog = page
        buttons = {i:h for h,(k,i,s,t,e) in dialog.items() if k=='Button' and e and s in (0,1)}
        if 1 not in buttons:
            continue
        # NSIS enables the navigation buttons before constructing the
        # per-page controls. Never click through an incomplete confirmation.
        if uninstall and not checked and 2 in buttons and not any(
                k=='Button' and s in (2,3) for k,i,s,t,e in dialog.values()):
            continue
        key = tuple((h,t) for h,(k,i,s,t,e) in dialog.items() if k!='Static')
        radios=[h for h,(k,i,s,t,e) in dialog.items() if k=='Button' and s in (4,9) and e]
        if upgrade and radios and not upgraded:
            if len(radios)<2:
                continue
            assert len(radios)==2
            # The second upgrade option is in-place replacement. Never
            # continue into the older uninstaller while testing this path.
            for radio,selected in zip(radios,(0,1)):
                message(radio,0xf1,selected)
                assert message(radio,0xf0)==selected
            upgraded=True
        if key==previous:
            continue
        previous = key
        print('Dialog',[(i,s,t) for k,i,s,t,e in dialog.values() if k in ('Button','Edit','ComboBox')],flush=True)
        action = 1
        if cancel and not any(k=='ComboBox' for k,i,s,t,e in dialog.values()):
            action = 2 if 2 in buttons else 6
        if action not in buttons:
            raise RuntimeError('Unexpected NSIS page')
        for hwnd,(kind,ctl,style,label,enabled) in dialog.items():
            if kind=='Edit' and label and Path(label)!=host.dest:
                raise RuntimeError('Unexpected target directory')
            if kind=='Button' and style in (2,3):
                if uninstall:
                    assert not message(hwnd,0xf0),'Delete application data must be unchecked'
                    checked = True
                else:
                    # Do not autorun or create shortcuts on the finish page.
                    message(hwnd,0xf1,0)
        if image(window) not in identities or image(buttons[action]) not in identities:
            raise RuntimeError('Unexpected installer process')
        # BM_CLICK may be discarded by an inactive window. Deliver the same
        # BN_CLICKED notification to this verified dialog without taking focus.
        if not user.PostMessageW(window,0x111,action,buttons[action]):
            raise RuntimeError('Cannot advance installer')
    if cancel:
        assert process.returncode==1
        print('PASS cancelled wizard',flush=True)
    else:
        assert process.returncode==0,process.returncode
        assert host.virtual(host.exe).exists()!=uninstall
        if upgrade:
            assert upgraded,'Missing upgrade choice'
        if uninstall:
            assert checked,'Missing data deletion checkbox'
        print('PASS wizard','uninstall retaining data' if uninstall else 'install',flush=True)


def reg(host,commands):
    script=host.base/'registry.cmd'
    token=uuid.uuid4().hex+'.txt'
    script.write_text('@echo off\n('+commands+') > "%LOCALAPPDATA%\\'+token+'" 2>&1\nexit /b 0\n')
    run(*host.start,'cmd.exe','/d','/c',script)
    return (host.local/token).read_text('mbcs',errors='replace')


def classes(host):
    keys=['.nkdb','.nkspace',r'NKDB Project\shell\open\command',r'NKDB Workspace\shell\open\command']
    content=reg(host,' & '.join(f'echo REGSTART & reg query "HKCU\\Software\\Classes\\{key}" /ve' for key in keys))
    values=[]
    for line in content.split('REGSTART')[1:]:
        value=re.search(r'REG_SZ[ \t]+([^\r\n]*)',line)
        values.append(value[1].strip() if value else '')
    assert len(values)==4
    return values


def association_test(host,standard,exam):
    assert classes(host)==['']*4,'Requires a clean isolated registry'
    external='Test.Owner.'+uuid.uuid4().hex
    reg(host,rf'reg add "HKCU\Software\Classes\.nkdb" /ve /d "{external}" /f')
    assert classes(host)[0]==external
    wizard(host,standard)
    expected=[external,'NKDB Workspace',f'"{host.exe}" "%1"',f'"{host.exe}" "%1"']
    assert classes(host)==expected,classes(host)
    host.install(standard)
    assert classes(host)==expected
    d=host.base/'isolated-exam'
    if d.exists():
        raise RuntimeError('Unexpected host folder')
    run(*host.start,exam.resolve(strict=True),'/S','/NS','/UPDATE','/D='+str(d))
    assert host.virtual(d/'NKDB Exam.exe').is_file() and classes(host)==expected
    host.wait_image(d/'NKDB Exam.exe')
    run(*host.start,d/'uninstall.exe','/S','_?='+str(d))
    assert not host.virtual(d/'NKDB Exam.exe').exists() and classes(host)==expected
    print('PASS preserved existing handler, standard reinstall, Exam install and uninstall',flush=True)


def retention_test(host,pw,standard):
    p=host.launch(pw)
    try:
        p.evaluate('window.nkReady')
        seed=p.evaluate(SEED,database())
        p.evaluate('nkDisk.flush()')
        # A silent update must not kill a live editor or overwrite files.
        try:
            run(*host.start,standard.resolve(strict=True),'/S','/NS','/UPDATE','/D='+str(host.dest))
        except subprocess.CalledProcessError as error:
            if error.returncode!=2:
                raise
        else:
            raise AssertionError('Installer did not reject an active application')
        compare(seed['original'],p.evaluate('WS.pack()'),'active update rejected')
        print('PASS refused silent install over live workspace',flush=True)
    finally:
        host.close()
    db=host.local/host.identifier/'workspace.sqlite3'
    frozen=records(db)
    default=classes(host)[0]
    changed='Test.Changed.'+uuid.uuid4().hex
    reg(host,rf'reg add "HKCU\Software\Classes\.nkspace" /ve /d "{changed}" /f')
    assert classes(host)[1]==changed
    wizard(host,cancel=True)
    assert host.virtual(host.exe).exists() and records(db)==frozen
    wizard(host)
    assert records(db)==frozen
    assert classes(host)==[default,changed,'',''],classes(host)
    host.install(standard)
    assert classes(host)[:2]==[default,changed]
    print('PASS preserved original and newly selected handlers after uninstall and reinstall',flush=True)
    p=host.launch(pw)
    try:
        p.evaluate('window.nkReady')
        compare(seed['original'],p.evaluate('WS.pack()'),'reinstall')
        compare(seed['original'],p.evaluate('id=>WS.readProject(id)',seed['other']),'inactive',name=False)
        print('PASS cancelled uninstall, confirmed uninstall, reinstall and recovery',flush=True)
    finally:
        host.close()


def upgrade_wizard(host,pw,old,standard,old_exam,exam):
    assert classes(host)==['']*4
    host.install(old)
    p=host.launch(pw)
    try:
        assert p.evaluate('DEEPDB_VERSION')=='4.5.0'
        seed=p.evaluate(SEED,database())
        p.evaluate('nkDisk.flush()')
    finally:
        host.close()
    host.wait_image(host.exe)
    wizard(host,standard,upgrade=True)
    p=host.launch(pw)
    try:
        assert p.evaluate('DEEPDB_VERSION').startswith('5.')
        compare(seed['original'],p.evaluate('WS.pack()'),'wizard upgraded')
        compare(seed['original'],p.evaluate('id=>WS.readProject(id)',seed['other']),'inactive',name=False)
        print('PASS 4.5 interactive in-place upgrade with data',flush=True)
    finally:
        host.close()
    expected=['NKDB Project','NKDB Workspace',f'"{host.exe}" "%1"',f'"{host.exe}" "%1"']
    assert classes(host)==expected
    d=host.base/'old-exam'
    if d.exists():
        raise RuntimeError('Unexpected host directory')
    for candidate in (old_exam,exam):
        host.wait_image(d/'NKDB Exam.exe')
        run(*host.start,candidate.resolve(strict=True),'/S','/NS','/UPDATE','/D='+str(d))
        assert not d.exists() and host.virtual(d/'NKDB Exam.exe').is_file()
        if candidate==old_exam:
            print('Legacy Exam claimed standard associations',classes(host)!=expected,flush=True)
    assert classes(host)==expected,classes(host)
    print('PASS old Exam upgrade restores the standard edition associations',flush=True)


if __name__=='__main__':
    if not __debug__ or os.name!='nt':
        raise SystemExit('Run with assertions enabled on Windows')
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('standard',type=Path)
    parser.add_argument('exam',type=Path)
    parser.add_argument('--legacy',nargs=2,type=Path,metavar=('STANDARD_45','EXAM_45'))
    args=parser.parse_args()
    if args.legacy:
        with Installation(False) as box, sync_playwright() as pw:
            upgrade_wizard(box,pw,args.legacy[0],args.standard,args.legacy[1],args.exam)
    with Installation(False) as box, sync_playwright() as pw:
        association_test(box,args.standard,args.exam)
        retention_test(box,pw,args.standard)
