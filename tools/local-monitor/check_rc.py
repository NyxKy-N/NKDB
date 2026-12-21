"""Offline acceptance checks for local benchmark logs. No user project reads."""
import argparse
import ast
import json
import math
import sys
from pathlib import Path


RUNS = dict(round=29, candidate=30, invite=30, localrc=31, unified=32, prefetch=32, integrated=33, transport=33, **{"audit34-":34,"audit35-":35,"audit36-":36,"audit37-":37,"audit38-":38})

RUNS["audit42-"]=42

def percentile(values):
    return sorted(values)[math.ceil(.95 * len(values)) - 1]


def assess(root, phase="notice"):
    status = dict(line.split() for line in (root / "stages.txt").read_text().splitlines() if len(line.split()) == 2)
    checks = []

    def lines(label):
        path = root / (label + ".log")
        if status.get(label) != "0" or not path.is_file():
            return []
        return path.read_text(encoding="utf8", errors="replace").splitlines()

    def check(label, samples, expected, target, reduce=percentile):
        valid = len(samples) >= expected and all(type(v) in (float, int) and math.isfinite(v) and v >= 0 for v in samples)
        result = reduce(samples) if valid else None
        passed = valid and (result >= target if reduce is min else result <= target)
        checks.append(dict(metric=label, count=len(samples), value=result, target=target,
                           outcome="PASS" if passed else "FAIL" if valid else "INCOMPLETE"))

    for size, limit, zoom, duration in [(2500, 5000, 80, 1800), (5000, 10000, 150, 900)]:
        labels = (f"render{RUNS[phase]}",) if phase in RUNS else ("full2", "auto2", "candidate-final", "soak" + str(size))
        for label in labels:
            rows = [json.loads(l) for l in lines(label) if l.startswith("{")]
            rows = [r for r in rows if r.get("size") == size]
            frames = [r for r in rows if "step" in r]
            key = f"{label}/{size}/"
            if label.startswith("soak"):
                check(key+"duration", [r["elapsed"] for r in frames[-1:]], 1, duration, min)
                rounds = 1
            else:
                rounds = 10
                check(key+"render p95", [r["cold"]["render"] for r in rows if "cold" in r], rounds, limit)
            check(key+"zoom p95", [z for r in frames for z in r["zoom"]], rounds*6, zoom)
            check(key+"min fps", [r["fps"] for r in frames], rounds, 30, min)
            check(key+"reopen", [len({r["run"] for r in rows if "hot" in r})] if rows else [], 1, rounds, min)

    for tag, targets in [("join", {"join_ms":2500, "batch_ms":200}),
                         ("dense", {"preview_ms":250, "editable_ms":1500, "batch_ms":500})]:
        series = "view" if phase in ("burst","tail") and tag=="dense" else phase
        samples = []
        for i in range(1,11):
            row = {}
            for line in lines(f"ab-{series}{i}-{tag}"):
                if line.startswith(("Local relay", "Guest timing")):
                    row.update(ast.literal_eval(line[line.index("{"):]))
                if line.startswith("Transport counters "):
                    row.update(json.loads(line[line.index("{"):]))
            if row.get("consistent") is True and row.get("people") == (10 if tag == "join" else 3):
                samples.append(row)
        for field, target in targets.items():
            values = [r.get(field) for r in samples]
            check(tag+"/"+field+" p95", [max(v) if isinstance(v,list) and v and None not in v else v for v in values],10,target)
    return checks


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory",type=Path)
    parser.add_argument("--phase",choices=["rc","opt","view","burst","tail","notice",*RUNS],default="notice")
    args = parser.parse_args()
    checks = assess(args.directory,args.phase)
    print(json.dumps(checks,indent=2,allow_nan=False))
    sys.exit(0 if all(c["outcome"]=="PASS" for c in checks) else 1)
