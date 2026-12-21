"""Summarize anonymous local samples. Keep raw counters in their original units."""
import ast
import json
import math
from check_rc import RUNS
from pathlib import Path
from compare_rc import compare


def distribution(values):
    seq=sorted(values)
    if not seq or any(type(v) not in (float,int) or not math.isfinite(v) for v in seq):
        raise ValueError('Invalid or missing measurements')
    return dict(n=len(seq),**{f'p{q}':round(seq[math.ceil(q*len(seq)/100)-1],3) for q in (50,95,99)})


def summarize(root,phase):
    checks=compare(root,phase)
    if any(c['minimum_result']=='INCOMPLETE' for c in checks):
        raise ValueError('Incomplete run. Review exit codes and sample counts.')
    output={'checks':checks}
    label='render'+str(RUNS[phase])
    rows=[json.loads(line) for line in (root/(label+'.log')).read_text().splitlines() if line.startswith('{')]
    for size in (2500,5000):
        local=[r for r in rows if r.get('size')==size]
        cold=[r['cold'] for r in local if 'cold' in r]
        frames=[r for r in local if 'step' in r]
        data={'cold_'+field:distribution(r[field] for r in cold) for field in ('render','load','first','save','drag','taskPct')}
        data.update({field:distribution(r[field] for r in frames) for field in ('input','fps','slowPct','rss','heap')})
        data['zoom']=distribution(z for r in frames for z in r['zoom'])
        data['hot']=distribution(r['hot'] for r in local if 'hot' in r)
        output[str(size)]=data
    for tag in ('join','dense'):
        records=[]
        for i in range(1,11):
            record={}
            for line in (root/f'ab-{phase}{i}-{tag}.log').read_text(encoding='utf8').splitlines():
                if line.startswith(('Local relay','Guest timing')):
                    record.update(ast.literal_eval(line[line.index('{'):]))
                elif line.startswith('Transport counters'):
                    record.update(json.loads(line[line.index('{'):]))
            records.append(record)
        output[tag]={key:distribution(r[key] for r in records) for key in ('join_ms','batch_ms','sent_bytes','received_bytes','sent_messages')}
        for key in ('editable_ms','initial_sync_ms','heap_mib','navigation_ms'):
            output[tag][key]=distribution(max(r[key]) for r in records)
        output[tag]['consistent_runs']=sum(r['consistent'] is True for r in records)
    return output


if __name__=='__main__':
    import sys
    print(json.dumps(summarize(Path(sys.argv[1]),sys.argv[2]),indent=2,allow_nan=False))
