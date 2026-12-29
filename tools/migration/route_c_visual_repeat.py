"""Repeat the original 17 seeks on fresh pages. Only local, synthetic data."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys

from PIL import Image, ImageChops
from route_c_bench import assets


TIMES = (0,187.5,375,750,843.75,850,875,900,925,975,1050,1125,1250,1450,1650,1850,2050)


def compare(name, first, second, output, same_build):
    rows = []
    for route in ("er", "ra"):
        for ms in TIMES:
            row = dict(pair=name, route=route, ms=ms, sameBuild=same_build,
                       originalGate=ms <= 850 or ms == 2050)
            rows.append(row)
            paths = [folder / f"{route}-{take}-{ms}.png" for folder,take in (first,second)]
            if not all(p.is_file() for p in paths):
                row["missing"] = True
                continue
            with Image.open(paths[0]) as a, Image.open(paths[1]) as b:
                if a.size != (2880,1800) or a.size != b.size:
                    row["unexpectedSize"] = [a.size, b.size]
                    continue
                delta = ImageChops.difference(a.convert("RGB"), b.convert("RGB"))
            if not same_build:
                delta.save(output / f"{name}-{route}-diff-{ms}.png")
            r,g,b = delta.split()
            peak = ImageChops.lighter(ImageChops.lighter(r,g),b)
            row.update(changed=peak.width*peak.height-peak.histogram()[0],
                       peak=peak.getextrema()[1],bounds=delta.getbbox())
            if ms == 750:
                print(name, route, ms, "changed", row["changed"], "max", row["peak"], flush=True)
    return rows


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("out", type=Path, help="New evidence directory")
    parser.add_argument("--frozen", type=int, default=4524)
    parser.add_argument("--candidate", type=int, help="Also repeat a second build and compare matching takes")
    args = parser.parse_args()
    ports = {"frozen":args.frozen}
    if args.candidate is not None:
        if args.candidate == args.frozen:
            parser.error("Use separate ports for separate builds")
        ports["candidate"] = args.candidate
    if not all(0 < p <= 65535 for p in ports.values()):
        parser.error("Invalid local port")
    if not __debug__:
        parser.error("Run with assertions enabled")
    output = args.out.resolve()
    output.mkdir(parents=True,exist_ok=False)
    before = {name:assets(port) for name,port in ports.items()}
    (output / "start.json").write_text(json.dumps(before,indent=2),encoding="utf-8")
    runs, rows = {}, []
    for theme in ("light","dark"):
        folders = {}
        for name,port in ports.items():
            label = f"{theme}-{name}"
            folders[name] = output / label
            env = dict(os.environ, BASE_PORT=str(port), AFTER_PORT=str(port),
                       GPU_VISUAL_DIR=str(folders[name]), GPU_VISUAL_THEME=theme, PYTHONUTF8="1")
            env.pop("GPU_VISUAL_DARK",None)
            env.pop("PYTHONOPTIMIZE",None)
            with (output / f"{label}.log").open("xb") as log:
                result = subprocess.run([sys.executable,"-u",str(Path(__file__).with_name("visual_gpu.py"))],
                                        env=env,stdout=log,stderr=subprocess.STDOUT,check=False)
            # Keep all failed runs. Never replace a failed take by a later match.
            runs[label] = result.returncode
            rows.extend(compare(label,(folders[name],"before"),(folders[name],"after"),output,True))
        if "candidate" in ports:
            for take in ("before","after"):
                rows.extend(compare(f"{theme}-cross-{take}",(folders["frozen"],take),
                                    (folders["candidate"],take),output,False))
    after = {name:assets(port) for name,port in ports.items()}
    failures = [r for r in rows if "changed" not in r or (r["changed"] and
                (r["sameBuild"] or r["originalGate"]))]
    stats = dict(comparisons=len(rows), identical=sum(r.get("changed")==0 for r in rows),
                 unmeasured=sum("changed" not in r for r in rows),
                 changedProtected=sum(bool(r.get("changed")) and (r["sameBuild"] or r["originalGate"]) for r in rows),
                 changedRedesign=sum(bool(r.get("changed")) and not (r["sameBuild"] or r["originalGate"]) for r in rows))
    results = dict(ports=ports, runs=runs, assetsUnchanged=before==after, end=after,
                   rows=rows, failures=failures, stats=stats, freshBrowserPerTake=True)
    (output / "results.json").write_text(json.dumps(results,indent=2),encoding="utf-8")
    print("runs",runs,"unchanged",before==after,"failed comparisons",len(failures),flush=True)
    print("pixel comparison",stats,flush=True)
    raise SystemExit(int(any(runs.values()) or bool(failures) or before!=after))


if __name__ == "__main__":
    main()
