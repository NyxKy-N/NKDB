"""Compare home with the approved 2.3.6 revision. Run from repository root."""

import base64
import http.server
import io
import os
import subprocess
import tempfile
import threading
import zipfile

from playwright.sync_api import sync_playwright


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    ref = os.environ.get("HOME_REF", "6384d4d")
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
    b = pw.chromium.launch(channel="chrome")
    shots = {}
    for directory in (tmp, "."):
        with http.server.ThreadingHTTPServer(
            ("127.0.0.1", 0), lambda *a, root=directory: Handler(*a, directory=root)
        ) as s:
            thread = threading.Thread(target=s.serve_forever, daemon=True)
            thread.start()
            for w, h in [
                (390, 844),
                (768, 1024),
                (1024, 768),
                (1366, 768),
                (1920, 1080),
                (2560, 1440),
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
