"""Default development check, from repository root with TEST_URL set.
Use --compare for both heap snapshots even without suspicious growth.
"""
import os
import subprocess
import sys
import time

def run(name, *args, **config):
    start=time.monotonic()
    env={k:v for k,v in os.environ.items() if not k.startswith('NKDB_')}
    env.update(config)
    result=subprocess.run([sys.executable,*args],env=env)
    print(name, result.returncode, round(time.monotonic()-start,1),'seconds', flush=True)
    return result.returncode

if __name__=='__main__':
    os.environ.setdefault('TEST_URL','http://localhost:4174/')
    results=[
        run('retention','next/test_retention.py',NKDB_COMPARE_HEAP='1' if '--compare' in sys.argv else ''),
        run('accelerated','next/bench_stability.py','next/dist','--quick'),
        run('room-release','tools/collab/test_ten.py',NKDB_BENCH_PEERS='3',NKDB_CHECK_RELEASE='1',NKDB_BENCH_MODE='full',NKDB_SIMULATE_EDITS='20')
    ]
    sys.exit(int(any(results)))
