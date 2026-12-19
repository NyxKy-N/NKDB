"""Compare home with the approved 2.3.7 revision and NKDB brand delta. Run from repository root."""

import base64
import http.server
import io
import os
import subprocess
import tempfile
import threading
import zipfile
from pathlib import Path

from playwright.sync_api import sync_playwright


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    ref = os.environ.get("HOME_REF", "77eeb3e")
    with zipfile.ZipFile(
        io.BytesIO(
            subprocess.check_output(
                [
                    "git",
                    "archive",
                    "--format=zip",
                    ref,
                    "assets",
                    "index.html",
                    "webmanifest.json",
                ]
            )
        )
    ) as z:
        z.extractall(tmp)
    # Apply the approved wordmark substitutions only to the reference copy.
    ref_home = Path(tmp) / "assets/js/home-alt.js"
    approved = (
        ref_home.read_text(encoding="utf8")
        .replace("deepDB home", "NKDB home")
        .replace(
            '>DEEP<span class="ah-word-dot">.</span>DB',
            '>NK<span class="ah-word-dot">.</span><span class="ah-word-db">DB</span>',
        )
        .replace("DEEP.DB", "NKDB")
        .replace("DEEPDB®", "NKDB®")
        .replace("/* deepDB ·", "/* NKDB ·")
        .replace("['D', 'D', 'B']", "['N', 'K', 'D', 'B']")
        .replace('ANGLES = [-9, 3, -4]', 'ANGLES = [-9, 3, -4, 6]')
        .replace('[-26, 22, -18][i % 3]', '[-26, 22, -18, 19][i % 4]')
    )
    ref_home.write_bytes(approved.encode("utf8"))
    # Only the approved homepage palette and four-key sizing may differ.
    for filename, substitutions in {
        "home-alt.css": [
            ('--ah-blue: #3d43ff;', '--ah-purple: #7042d9;\n  --ah-purple-light: #bd9aff;'),
            ('.ah-word-dot { color:', '.ah-word-dot, .ah-word-db { color:'),
            ('--ah-blue', '--ah-purple'),
            ('#9fa4ff', 'var(--ah-purple-light)'),
            ('#aab0ff', 'var(--ah-purple-light)'),
            ('rgba(61, 67, 255, 0.6)', 'rgba(189, 154, 255, 0.6)'),
            ('.ah-keys .ah-key {', '.ah-keys .ah-key {\n  max-width: calc(7.5vw - 10px);'),
        ],
        "theme.css": [
            ('body[data-route="home"] .althome { --accent: #1b18ff; }', 'body[data-route="home"] .althome { --accent: var(--ah-purple); }'),
        ],
    }.items():
        ref = Path(tmp) / "assets/css" / filename
        style = ref.read_text(encoding="utf8")
        for old, new in substitutions:
            assert old in style, old
            style = style.replace(old, new)
        ref.write_bytes(style.encode("utf8"))
    # Apply only the reviewed responsive and scroll changes to the isolated reference.
    subprocess.run(
        ["git", "-c", "core.autocrlf=false", "apply", "--whitespace=nowarn", "-"],
        input=Path(__file__).with_name("home-responsive.patch").read_bytes().replace(b"\r\n", b"\n"),
        cwd=tmp, check=True,
    )
    # Keep the approved content and section markup. Only the progress
    # control now contains buttons. Motion code is exercised separately.
    def layout(script):
        prefix, rest = script.split('<i id="ahWorkBar"></i>', 1)
        return prefix, rest.split('</b></div>', 1)[1].split('function mount(root)', 1)[0]
    assert layout(ref_home.read_text(encoding="utf8")) == layout(
        Path("assets/js/home-alt.js").read_text(encoding="utf8")
    )
    for item in [
        "assets/css/home-alt.css",
        *[
            str(x.relative_to(tmp))
            for x in (Path(tmp) / "assets/img/shots").glob("*.png")
        ],
    ]:
        if item.endswith(".css"):
            approved_css = (Path(tmp) / item).read_text(encoding="utf8")
            assert Path(item).read_text(encoding="utf8").startswith(approved_css)
        else:
            assert (Path(tmp) / item).read_bytes() == Path(item).read_bytes()
    ref_html = Path(tmp) / "index.html"
    ref_html.write_text(
        ref_html.read_text(encoding="utf8").replace("deep<strong>DB", "NK<strong>DB"),
        encoding="utf8",
    )
    b = pw.chromium.launch(channel="chrome")
    shots = {}
    for directory in (tmp, os.environ.get("NKDB_HOME_BUILD", ".")):
        with http.server.ThreadingHTTPServer(
            ("127.0.0.1", 0), lambda *a, root=directory: Handler(*a, directory=root)
        ) as s:
            thread = threading.Thread(target=s.serve_forever, daemon=True)
            thread.start()
            for w, h in [
                (360, 800),
                (390, 844),
                (768, 1024),
                (1024, 768),
                (1366, 768),
                (1440, 900),
                (1920, 1080),
                (2560, 1440),
                (3840, 2160),
            ]:
                p = b.new_page(
                    service_workers="block",
                    reduced_motion="reduce",
                    viewport={"width": w, "height": h},
                )
                p.add_init_script("Math.random=()=>0.42")
                p.goto(f"http://127.0.0.1:{s.server_port}/#/")
                p.wait_for_selector(".ah-word")
                p.evaluate("document.fonts.ready")
                p.wait_for_timeout(300)
                img = p.screenshot(animations="disabled")
                if directory == "." and w in (390, 1366):
                    Path(f"desktop/dist/nk-home-{w}.png").write_bytes(img)
                if directory == tmp:
                    shots[w] = img
                else:
                    delta = p.evaluate(
                        """async images=>{
                      const [a,b]=await Promise.all(images.map(async src=>{
                        const im=new Image();im.src='data:image/png;base64,'+src;await im.decode();
                        const canvas=document.createElement('canvas');
                        canvas.width=im.width;canvas.height=im.height;
                        const ctx=canvas.getContext('2d');ctx.drawImage(im,0,0);
                        return ctx.getImageData(0,0,im.width,im.height).data;
                      }));
                      let n=0;
                      for(let i=0;i<a.length;i+=4)
                        if(Math.max(...[0,1,2].map(j=>Math.abs(a[i+j]-b[i+j])))>4)n++;
                      return n;
                    }""",
                        [base64.b64encode(x).decode() for x in (shots[w], img)],
                    )
                    print(w, delta, "changed pixels")
                    assert delta <= w * h * 0.0001, w
                p.close()
            s.shutdown()
            thread.join()
    b.close()
