"""Opt-in direct WebRTC check on one unlocked Android phone on the same LAN.

Run from the repository root with a fresh -PnkdbFixture=true debug APK.
Only the fixture is installed, without -r or -g, and removed after the run.
This script never changes permissions, Wi-Fi, display or lock settings.
"""
import argparse
import os
from pathlib import Path
import re
import subprocess
import sys
import time

PACKAGE = "app.nkdb.companion.fixture"


def main(apk):
    sdk = Path(os.environ["ANDROID_HOME"])
    aapt = max((sdk / "build-tools").glob("*/aapt.exe"))
    info = subprocess.check_output([aapt, "dump", "badging", apk], encoding="utf-8")
    if not info.startswith(f"package: name='{PACKAGE}'") or "application-debuggable" not in info:
        raise SystemExit("Expected a debuggable NKDB fixture")
    devices = subprocess.check_output(["adb", "devices"], text=True).splitlines()[1:]
    phones = [s.split()[0] for s in devices if s.endswith("\tdevice") and not s.startswith("emulator-")]
    if len(phones) != 1:
        raise SystemExit("Expected one authorized physical device")
    env = dict(os.environ, ANDROID_SERIAL=phones[0], NKDB_TEST_ANDROID="1",
               NKDB_TEST_RELAY="0", NKDB_TEST_AVD_HOST="0", NKDB_TEST_RECONNECT="0",
               NKDB_BACKGROUND_SECONDS="0")
    for key in ("NKDB_GPU_LOGIN", "NKDB_TEST_RELOAD", "NKDB_PHONE_LOGIN", "CONFLICT",
                "PAIR", "FIREFOX", "NKDB_FIXTURE_TURN_FILE", "MOBILE"):
        env.pop(key, None)

    def adb(*args, timeout=12):
        result = subprocess.run(["adb", *args], env=env, text=True, capture_output=True,
                                timeout=timeout, errors="replace")
        if result.returncode:
            # Do not log paths, serials, descriptions, URLs or package lists.
            status = re.search(r"\b(INSTALL(?:_PARSE)?_FAILED_[A-Z0-9_]+)\b",
                               result.stdout + result.stderr)
            code = status[1] if status else f"exit {result.returncode}"
            raise RuntimeError(f"ADB {args[0]} unsuccessful ({code})")
        return result.stdout.strip()

    def available():
        return ("mWakefulness=Awake" in adb("shell", "dumpsys", "power") and
                re.search(r"^\s*showing=false\s*$", adb("shell", "dumpsys", "window", "policy"), re.M)
                and adb("shell", "am", "get-current-user") == "0")

    def present():
        return bool(adb("shell", "pm", "list", "packages", "-u", PACKAGE))

    if present() or not available():
        raise SystemExit("Fixture already present or device unavailable")
    if "-R: disallow replacement" not in adb("shell", "pm", "help"):
        raise SystemExit("Cannot verify package replacement protection")
    # -R rejects replacement on current platform tools. Do not retry with -r.
    if "Success" not in adb("install", "-R", "--user", "0", str(apk), timeout=60):
        raise SystemExit("Fixture installation did not succeed")
    try:
        if not available():
            raise SystemExit("Device unavailable")
        adb("shell", "am", "start", "-W", "-n", PACKAGE+"/app.nkdb.companion.MainActivity")
        for _ in range(50):
            pid = adb("shell", "pidof", PACKAGE)
            if pid.isdigit() and "webview_devtools_remote_"+pid in adb("shell", "cat", "/proc/net/unix"):
                break
            time.sleep(.25)
        else:
            raise SystemExit("Fixture WebView unavailable")
        if not available():
            raise SystemExit("Device unavailable")
        print("Physical Android", adb("shell", "getprop", "ro.build.version.sdk"),
              "isolated direct run, no permission grants", flush=True)
        subprocess.run([sys.executable, "-u", "device-service/test-flow.py"], env=env,
                       timeout=4*78+2*90+180, check=True)
    finally:
        if "Success" not in adb("uninstall", PACKAGE, timeout=30) or present():
            raise RuntimeError("Verify cleanup of the newly installed fixture")
        print("PASS fixture removed", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk", type=Path)
    parser.add_argument("--physical-lan", required=True, action="store_true")
    main(parser.parse_args().apk.resolve(strict=True))
