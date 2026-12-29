"""Verify the complete interaction matrix across one or more local run segments."""
import argparse
import csv
import json
import math
from pathlib import Path


def percentile(rows, field, q):
    numbers = sorted(r[field] for r in rows if isinstance(r.get(field), (int, float)))
    return round(numbers[math.ceil(q*len(numbers))-1], 2) if numbers else ""


def report(inputs, output):
    manifest = json.loads((Path(__file__).parent / "route-c-inputs/manifest.json").read_text(encoding="utf-8"))
    cases = [item["file"] for item in manifest["cases"]]
    rounds = manifest["interaction"]["repetitions"]
    expected = [(i, case, edition) for i in range(rounds) for case in cases
                for edition in (("standard", "exam") if i%2 == 0 else ("exam", "standard"))]
    observations = []
    for path in inputs:
        with path.open(encoding="utf-8") as file:
            for line in file:
                row = json.loads(line)
                observations.append(row)
    if [(r["round"], r["case"], r["edition"]) for r in observations] != expected:
        raise SystemExit("Missing, duplicated or out-of-order results")
    failures = 0
    with output.open("x", encoding="utf-8-sig", newline="") as file:
        writer = csv.writer(file, lineterminator="\n")
        writer.writerow(["样例", "版别", "计划轮数", "全程成功", "失败轮次及阶段", "阶段",
                         "有效样本", "阶段时长 P50 ms", "阶段时长 P95 ms", "最大回调间隔 ms",
                         "大于 33.3 ms 的间隔数", "长任务数"])
        for case in cases:
            for edition in ("standard", "exam"):
                samples = [r for r in observations if r["case"] == case and r["edition"] == edition]
                good = [r for r in samples if r["ok"] and not r["errors"] and r["stage"] == "complete"
                        and r["exportBytes"] > 0 and ("Exam validation" in r["na"]) == (edition == "exam")]
                bad = [f"{r['round']} {r['stage']}" for r in samples if r not in good]
                failures += len(bad)
                stages = dict.fromkeys(k for r in good for k in r["metrics"])
                for stage in stages or ["未完成"]:
                    data = [r["metrics"][stage] for r in good if stage in r["metrics"]]
                    writer.writerow([case, edition, rounds, len(good), " / ".join(bad), stage, len(data),
                                     percentile(data,"durationMs",.5), percentile(data,"durationMs",.95),
                                     percentile(data,"maxMs",1),
                                     sum(d["over33"] for d in data) if data else "",
                                     sum(d["longTasks"] for d in data) if data else ""])
    print(f"{len(expected)-failures}/{len(expected)} passed, {len(inputs)} process segments")
    return int(bool(failures))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("inputs", nargs="+", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    raise SystemExit(report(args.inputs, args.out))
