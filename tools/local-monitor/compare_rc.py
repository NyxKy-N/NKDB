import argparse
import json
from pathlib import Path
from check_rc import assess, percentile
import math
from check_rc import RUNS

def compare(root, phase):
    config=json.loads(Path(__file__).with_name('rc1.json').read_text())
    rows=assess(root,phase)
    label='feedback'+str(RUNS[phase])
    status=dict(l.split() for l in (root/'stages.txt').read_text().splitlines() if len(l.split())==2)
    path=root/(label+'.log')
    data=[json.loads(l) for l in path.read_text().splitlines() if l.startswith('{')] if path.exists() and status.get(label)=='0' else []
    bench=label.replace('feedback','render')
    source=root/(bench+'.log')
    frames=[json.loads(l) for l in source.read_text().splitlines() if l.startswith('{')] if source.exists() and status.get(bench)=='0' else []
    for size,target in [(2500,50),(5000,100)]:
        inputs=[x.get('input') for x in frames if x.get('size')==size and 'step' in x]
        valid=len(inputs)>=10 and all(type(v) in (float,int) and math.isfinite(v) and v>=0 for v in inputs)
        rows.append(dict(metric=f'{size}/input p95',target=target,count=len(inputs),
                         value=percentile(inputs) if valid else None,outcome='UNSCORED'))
        values=[x.get('canvas') for d in data if d['size']==size for x in d['samples']]
        valid=len(values)>=4 and all(type(v) in (float,int) and math.isfinite(v) and v>=0 for v in values)
        rows.append(dict(metric=f'{size}/wheel canvas p95',target=target,count=len(values),
                         value=percentile(values) if valid else None,outcome='UNSCORED'))
    for row in rows:
        key=row['metric'].split('/',1)[1] if row['metric'].startswith('render') else row['metric']
        for field,target in zip(('minimum','goal'),config.get(key,[row['target']]*2)):
            value=row['value']
            row[field]=target
            ok=value is not None and (value>=target if key.endswith(('fps','reopen')) else value<=target)
            row[field+'_result']='INCOMPLETE' if value is None else 'PASS' if ok else 'FAIL'
    return rows

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('directory',type=Path)
    parser.add_argument('--phase',choices=list(RUNS),required=True)
    args=parser.parse_args()
    rows=compare(args.directory,args.phase)
    print(json.dumps(rows,indent=2,allow_nan=False))
    raise SystemExit(int(any(r['minimum_result']!='PASS' for r in rows)))
