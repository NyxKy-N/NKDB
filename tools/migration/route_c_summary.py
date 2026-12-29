"""Publish a local, reproducible comparison without dropping failed cohorts."""
import argparse
import json
from pathlib import Path
from route_c_bench import ROUTES


def fmt(value):
    return "未测" if value is None else f"{value:.2f}"


def comparison(a, b):
    return f"{fmt(a)} → {fmt(b)}"


def report(folder):
    plan = json.loads((folder / "plan.json").read_text(encoding="utf-8"))
    end = folder / "end.json"
    stable = end.exists() and json.loads(end.read_text(encoding="utf-8"))["unchanged"]
    expected = plan["rounds"]
    lines = [
        "# 路线 C 保存动画对照",
        "",
        f"来源为 `{folder.as_posix()}`。两组资源首尾校验" + ("一致。" if stable else "未通过或尚未结束。"),
        f"每组计划 {expected} 对。1440 × 900，DPR {plan['dpr']}。在隔离 Chrome 中用 Playwright 触发。表格按改前 → 改后排列，时间单位为毫秒。帧间隔来自回调，不能推断显示器实际呈现时间。没有测量显存。",
        "",
        "每侧分位数和总数按该侧有效样本汇总。成功数不同的行不能直接比较总次数或总时长。最后一列只对同轮且环境匹配的样本计算差值，负值表示时间减少。",
        "",
        "|页面|分组|触发|成功数|有效配对|挂载 P95|间隔 P50|间隔 P95|间隔 P99|最坏|超过 33.3 / 50 / 100 次数|慢间隔合计|长任务数|挂载配对变化中位数 [最小, 最大]|",
        "|---|---|---|---:|---:|---|---|---|---|---|---|---|---|---|",
    ]
    missing, paired, failures, limit = [], 0, 0, []
    for route in ROUTES:
        for kind in ("cold", "warmed", "restart"):
            path = folder / f"{route}-{kind}.json"
            if not path.exists():
                missing.append(path.stem)
                continue
            result = json.loads(path.read_text(encoding="utf-8"))
            if not result["complete"]:
                missing.append(path.stem)
            for name, row in result["phases"].items():
                a, b = row["before"], row["after"]
                failures += a["failed"] + b["failed"]
                comp = row["comparison"]
                paired += comp["count"]
                delta = comp["changes"].get("mount")
                spread = "未测" if not delta else (
                    f"{fmt(delta['median'])} [{fmt(delta['low'])}, {fmt(delta['high'])}]")
                if b["mountP95"] is not None and b["mountP95"] > 16.7:
                    limit.append(f"{route}/{kind}/{name}")
                fields = [route, kind, name, f"{a['succeeded']} → {b['succeeded']}", str(comp["count"])]
                fields.extend(comparison(a[key], b[key]) for key in ("mountP95", "p50", "p95", "p99", "worst"))
                def counts(side):
                    return " / ".join(str(side["over"][k]) for k in ("33.3","50","100")) if side["succeeded"] else "未测"
                fields.append(counts(a) + " → " + counts(b))
                fields.extend(comparison(a[key] if a["succeeded"] else None, b[key] if b["succeeded"] else None)
                              for key in ("slowMs", "longTasks"))
                fields.append(spread)
                lines.append("|" + "|".join(fields) + "|")
    total = len(ROUTES) * 3 * expected * 2
    lines += ["", f"计划 {total * 2} 次触发，有效配对 {paired}/{total}。已有分组失败或缺样 {failures} 次。"
              "首次与复播分开，重启引导轮未计入。指标仅统计有数据的有效轮次，跨版本配对要求浏览器、渲染器、尺寸、DPR、窗口模式、语言、主题、动效模式与焦点匹配。",
              "", "缺失或不完整的批次为 " + ("、".join(missing) or "无") + "。",
              "", "改后观察到挂载 P95 超过 16.7 ms 的分组为 " + ("、".join(limit) or "无已测超限组") + "。",
              "", "各页 JSON 保留每轮、冷启动、渲染窗口、任务、堆、节点和相对变化。原始 JSONL 中保留触发结果与失败记录。计划与首尾资产摘要分别见 plan.json 和 end.json。样本量有限，配对变化仅描述本机观察。"]
    return "\n".join(lines) + "\n", stable and not missing and paired == total


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    text, complete = report(args.folder)
    with args.output.open("x", encoding="utf-8") as file:
        file.write(text)
    raise SystemExit(0 if complete else 1)
