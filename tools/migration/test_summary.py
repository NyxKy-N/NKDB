"""Consolidate actual exit codes. Keep earlier failures and build boundaries."""
import csv
from pathlib import Path
import argparse

parser=argparse.ArgumentParser()
parser.add_argument("suites",nargs="+",help="chronological suite directories")
parser.add_argument("--final",nargs="+",required=True,help="suites on the last build")
parser.add_argument('--output',default='regression.csv',help='CSV file name inside docs/5.0')
args=parser.parse_args()
if Path(args.output).name!=args.output or not args.output.endswith('.csv'):
    parser.error('Expected CSV file name')
root=Path(__file__).resolve().parents[2]
base=root/"test-results/refactor5"
rows={f.stem:[] for f in (root/"next").glob("test_*.py")}
for suite in args.suites:
    results=list((base/suite).glob("*/result.txt"))
    if not results:
        raise SystemExit(f"No results in {suite}")
    for path in results:
        name,code,duration=path.read_text("utf8").strip().split()
        assert name=='test_'+path.parent.name and float(duration)>=0
        log=f"{suite}/{name}.log"
        assert (base/log).is_file()
        rows[name].append((int(code),log,suite in args.final))
with (root/"docs/5.0"/args.output).open("w",encoding="utf-8-sig",newline="") as stream:
    out=csv.writer(stream,lineterminator="\n")
    out.writerow(["脚本","结果","日志相对 test-results/refactor5","版本范围","此前失败记录"])
    for name,runs in sorted(rows.items()):
        if not runs:
            out.writerow([name+'.py',"未执行","","",""])
            continue
        code,log,final=runs[-1]
        earlier=" | ".join(path for status,path,_ in runs[:-1] if status)
        out.writerow([name+'.py',"通过" if not code else "失败",log,
                      "本轮最终构建" if final else "本轮迭代构建",earlier])
missing=[name for name,runs in rows.items() if not runs]
failed=[name for name,runs in rows.items() if runs and runs[-1][0]]
print("scripts",len(rows),"final",sum(1 for runs in rows.values() if runs and runs[-1][2]),
      "missing",missing,"failed",failed)
raise SystemExit(int(bool(missing or failed)))
