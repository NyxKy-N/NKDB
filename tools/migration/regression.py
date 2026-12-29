"""Run NKDB web scripts on the local isolated build. Retain every failure."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import os
import subprocess
import sys
import time

root = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
parser.add_argument("suite", help="new directory name in test-results/refactor5")
parser.add_argument("tests", nargs="*", help="test names without test_ or .py")
parser.add_argument("--jobs", type=int, default=3)
args = parser.parse_intermixed_args()
if not args.suite.replace("-", "").isalnum():
    parser.error("Use a unique alphanumeric run name")
out = root / "test-results" / "refactor5" / args.suite
out.mkdir(parents=True, exist_ok=False)
cases = {p.stem[5:]:p for p in (root/"next").glob("test_*.py")}
chosen = args.tests or sorted(cases)
if set(chosen) - cases.keys():
    parser.error("Unknown script")

class Static(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

class Loopback(ThreadingHTTPServer):
    request_queue_size = 128

# Reserve the host before launching each script. Separate listeners avoid
# connection refusals during simultaneous cold loads on Windows.
def exercise(name):
    if name == "room_checkpoint":
        return run(name, "http://127.0.0.1:4174/")
    with Loopback(("127.0.0.1",0),partial(Static,directory=str(root/"next/dist"))) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            return run(name, f"http://127.0.0.1:{server.server_port}/")
        finally:
            server.shutdown()
            thread.join()

def run(name, url):
    script = cases[name]
    folder = out / name
    folder.mkdir()
    env = dict(os.environ, PYTHONUTF8="1", TEST_URL=url, TEST_EXAM_URL="http://127.0.0.1:4519/",
               NKDB_EVIDENCE=str(folder), QUALITY=str(folder))
    command = [sys.executable, "-u", str(script)]
    if name == "zoom_feedback":
        command.append("next/dist")
    started = time.monotonic()
    with (out / (script.stem + ".log")).open("wb") as stream:
        try:
            code = subprocess.run(command, env=env, cwd=root, stdout=stream, stderr=stream, timeout=420).returncode
        except subprocess.TimeoutExpired:
            code = -1
    line = f"{script.stem} {code} {time.monotonic()-started:.1f}"
    (folder/"result.txt").write_text(line+"\n",encoding="utf-8")
    print(line, flush=True)
    return code

# Keep the measured zoom threshold isolated from other browser processes.
isolated = [name for name in chosen if name in {"zoom_feedback", "zoom_settle"}]
results = [exercise(name) for name in isolated]
with ThreadPoolExecutor(args.jobs) as pool:
    results.extend(pool.map(exercise, (name for name in chosen if name not in isolated)))
print(f"{results.count(0)}/{len(results)} passed", flush=True)
sys.exit(int(any(results)))
