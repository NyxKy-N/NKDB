"""Check APK imports against the production WebView's exact local allowlist."""
from pathlib import Path
import re
import zipfile

app = Path("android-companion/app")
source = (app / "src/main/java/app/nkdb/companion/MainActivity.kt").read_text(encoding="utf-8")
allowed = set(re.findall(r'"([^"]+)"', re.search(r'name !in setOf\(([^)]+)\)', source)[1]))
with zipfile.ZipFile(app / "build/outputs/apk/debug/app-debug.apk") as apk:
    pending = ["companion.html"]
    checked = set()
    while pending:
        name = pending.pop()
        if name in checked:
            continue
        assert name in allowed, f"WebView refuses {name}"
        data = apk.read("assets/" + name)
        checked.add(name)
        if name.endswith(".html"):
            pending += re.findall(r'(?:href|src)="([^"]+)"', data.decode())
        if name.endswith(".js"):
            assert data == (Path("next/device-sync") / name).read_bytes(), f"stale asset {name}"
            pending += re.findall(r"""(?:from\s*|import\s*\(?\s*)['"]\./([^'"]+)['"]""", data.decode())
    assert {"main.js","aurora.js","aurora-pool.js"} <= checked
    print("PASS offline WebView imports",sorted(checked))
