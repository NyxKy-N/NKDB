"""Run the existing device flow only in a new disposable Windows AVD.

Build with gradle -p android-companion --offline -PnkdbFixture=true assembleDebug
and pass a copy of that fixture APK. Uses neither Android Studio AVDs nor a
connected user's device. A dedicated emulator port and random AVD name are
verified again before installing or shutting down.
"""
import os
from contextlib import contextmanager
import json
from pathlib import Path
import re
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import uuid

sdk = Path(os.environ["ANDROID_HOME"]).resolve()
apk = Path(sys.argv[1]).resolve(strict=True)
adb = sdk / "platform-tools/adb.exe"
emulator = sdk / "emulator/emulator.exe"
image = Path("system-images/android-36/google_apis/x86_64")
assert (sdk / image / "system.img").is_file()
name = "NKDB" + uuid.uuid4().hex[:12]
package = "app.nkdb.companion.fixture"
aapt = max((sdk / "build-tools").glob("*/aapt.exe"))
badging = subprocess.check_output([aapt,"dump","badging",apk],text=True,encoding="utf-8")
if not badging.startswith("package: name='"+package+"'"):
    raise SystemExit("Expected an isolated fixture APK")
def free(port):
    try:
        with socket.socket() as sock:
            sock.bind(("127.0.0.1",port))
            return True
    except OSError:
        return False

existing = subprocess.check_output([adb,"devices"],text=True)
port = next(p for p in range(5556,5586,2) if free(p) and free(p+1) and "emulator-"+str(p) not in existing)
serial = f"emulator-{port}"
def run(*args,timeout=18):
    return subprocess.check_output([adb,"-s",serial,*args],text=True,timeout=timeout,stderr=subprocess.STDOUT).strip()
def mine():
    try:
        return name in run("emu","avd","name").splitlines()
    except subprocess.SubprocessError:
        return False

@contextmanager
def relay_group(root,env):
    """Optional loopback control. Never retry a failed direct run in this mode."""
    env.pop("NKDB_FIXTURE_TURN_FILE",None)
    if env.get("NKDB_TEST_RELAY")!="1":
        print("Network group: direct",flush=True)
        yield
        return
    if env.get("NKDB_TEST_RELAY_STDIO")=="1":
        from route_c_turn import local_turn
        print("Network group: isolated TURN with local stdio",flush=True)
        with local_turn() as settings:
            env["NKDB_FIXTURE_TURN_FILE"]=str(settings)
            try:
                yield
            finally:
                env.pop("NKDB_FIXTURE_TURN_FILE",None)
        return
    print("Network group: local TURN control only",flush=True)
    def docker(*args):
        return subprocess.check_output(["docker",*args],text=True,timeout=45).strip()
    network="nkdb-fixture-"+uuid.uuid4().hex
    docker("network","create","--internal",network)
    containers=[]
    try:
        # Two separate relay allocations on an isolated bridge. Only the
        # TCP listener of each service is published on the host loopback.
        config={}
        for role in ["browser","webview"]:
            credential=secrets.token_hex(24)
            path=root/(role+".conf")
            path.write_text("lt-cred-mech\nrealm=nkdb.invalid\nuser=fixture:"+credential+
                            "\nno-tls\nno-dtls\nno-multicast-peers\nno-udp\nno-cli\n",encoding="ascii")
            container="nkdb-fixture-"+uuid.uuid4().hex
            docker("run","--name",container,"-d","--pull=never","--network",network,
                   "--log-driver","none","-p","127.0.0.1::3478/tcp",
                   "--mount",f"type=bind,source={path},target=/tmp/nkdb-test.conf,readonly",
                   "coturn/coturn:alpine","-c","/tmp/nkdb-test.conf")
            containers.append(container)
            mapped=re.fullmatch(r"127\.0\.0\.1:(\d+)",docker("port",container,"3478/tcp"))
            if not mapped:raise RuntimeError("Expected loopback TURN fixture")
            config[role]={"port":int(mapped[1]),"credential":credential}
        settings=root/"turn.json"
        settings.write_text(json.dumps(config),encoding="ascii")
        env["NKDB_FIXTURE_TURN_FILE"]=str(settings)
        yield
    finally:
        env.pop("NKDB_FIXTURE_TURN_FILE",None)
        try:
            if containers:docker("rm","-fv",*containers)
        finally:
            docker("network","rm",network)

with tempfile.TemporaryDirectory(prefix="nkdb-emulator-",ignore_cleanup_errors=True) as tmp:
    root = Path(tmp)
    avd = root / (name+".avd")
    avd.mkdir()
    (root/(name+".ini")).write_text(f"avd.ini.encoding=UTF-8\npath={avd}\ntarget=android-36\n",encoding="utf-8")
    (avd/"config.ini").write_text(f"""AvdId={name}
avd.ini.displayname={name}
abi.type=x86_64
hw.cpu.arch=x86_64
hw.cpu.ncore=2
hw.ramSize=3072
hw.lcd.height=1920
hw.lcd.width=1080
hw.lcd.density=420
hw.gpu.enabled=yes
hw.keyboard=yes
hw.mainKeys=no
hw.sdCard=no
disk.dataPartition.size=3G
image.sysdir.1={image.as_posix()}/
tag.id=google_apis
tag.display=Google APIs
showDeviceFrame=no
""",encoding="utf-8")
    env=dict(os.environ,ANDROID_AVD_HOME=tmp,ANDROID_EMULATOR_HOME=tmp,ANDROID_SERIAL=serial,
             ANDROID_SDK_ROOT=str(sdk),NKDB_TEST_ANDROID="1",
             PATH=str(adb.parent)+os.pathsep+os.environ["PATH"])
    for key in ["NKDB_GPU_LOGIN","NKDB_TEST_RELOAD","NKDB_PHONE_LOGIN","CONFLICT","PAIR","FIREFOX","NKDB_FIXTURE_TURN_FILE"]:
        env.pop(key,None)
    assert Path(shutil.which("adb",path=env["PATH"])).resolve()==adb
    log = (root/"boot.log").open("w+b")
    process=subprocess.Popen([emulator,"-avd",name,"-port",str(port),"-no-window","-no-audio",
        "-no-boot-anim","-no-snapshot","-no-metrics","-gpu","host",
        "-camera-back","none","-camera-front","none"],env=env,creationflags=subprocess.CREATE_NO_WINDOW,
        stdout=log,stderr=subprocess.STDOUT,stdin=subprocess.DEVNULL)
    log.close()
    try:
        for i in range(100):
            if process.poll() is not None:
                for line in (root/"boot.log").read_text(errors="replace").splitlines()[-25:]:
                    if not any(k in line.lower() for k in ("key","token","jwt","auth")):
                        print(line.replace(str(Path.home()),"~"))
                raise RuntimeError(f"Emulator exited before boot {process.returncode}")
            try:
                if run("shell","getprop","sys.boot_completed",timeout=5)=="1":break
            except subprocess.SubprocessError:pass
            time.sleep(2)
        else:
            for line in (root/"boot.log").read_text(errors="replace").splitlines()[-12:]:
                if not any(k in line.lower() for k in ("key","token","jwt","auth")):
                    print(line.replace(str(Path.home()),"~"))
            raise TimeoutError("Android boot")
        if not mine():raise RuntimeError("Unexpected emulator serial")
        print("Isolated AVD",run("shell","getprop","ro.build.version.sdk"),flush=True)
        print(run("install","-g",str(apk),timeout=90),flush=True)
        run("shell","am","start","-W","-n",package+"/app.nkdb.companion.MainActivity",timeout=50)
        for i in range(60):
            if "webview_devtools_remote_" in run("shell","cat","/proc/net/unix"):break
            time.sleep(1)
        else:raise TimeoutError("WebView debugging")
        print("WebView ready",flush=True)
        # Four independently bounded transfer legs, two real restarts, login,
        # account approval, optional background dwell and shutdown allowance.
        budget=4*78+2*90+180+max(0,int(env.get("NKDB_BACKGROUND_SECONDS","0")))
        if env.get("NKDB_TEST_RECONNECT")=="1":budget+=120
        with relay_group(root,env):
            subprocess.run([sys.executable,"-u","device-service/test-flow.py"],env=env,timeout=budget,check=True)
    finally:
        if process.poll() is None:
            if mine():run("emu","kill")
            try:process.wait(timeout=25)
            except subprocess.TimeoutExpired:
                process.terminate()
                process.wait(timeout=15)
