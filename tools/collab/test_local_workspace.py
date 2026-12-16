"""Run with a local TEST_URL and CHROMIUM_PATH from the repository root."""

import os
import subprocess
import sys
from urllib.parse import urlparse

if urlparse(os.environ["TEST_URL"]).hostname not in ("127.0.0.1", "localhost"):
    raise ValueError("Local TEST_URL required")
broker = subprocess.Popen(
    ["node", "tools/collab/loopback.mjs"],
    stdin=subprocess.PIPE,
    stdout=subprocess.PIPE,
    text=True,
)
try:
    port = broker.stdout.readline().strip()
    subprocess.run(
        [sys.executable, "tools/collab/test_workspace.py"],
        env={**os.environ, "NKDB_LOOPBACK_PORT": port},
        check=True,
        timeout=180,
    )
finally:
    broker.terminate()
    broker.wait()
