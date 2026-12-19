"""Run with a local TEST_URL and CHROMIUM_PATH from the repository root."""

import json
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
    broker.stdin.close()
    broker.wait(timeout=10)
if os.getenv('NKDB_TEST_NETWORK')=='jitter':
    counts=json.loads(broker.stdout.readline())
    print('Local MQTT fault delivery counts', counts)
    assert all(counts[k]>0 for k in ('delayed','duplicated','dropped','reordered'))
