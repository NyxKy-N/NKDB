"""Print strong root paths to new detached elements in synthetic CDP snapshots."""
import json,sys
from array import array
from pathlib import Path
from collections import deque
def paths(folder):
    def read(name):
        return json.loads((folder/(name+'.heapsnapshot')).read_text(encoding='utf8'))
    old=read('warm')
    ids=set(old['nodes'][2::len(old['snapshot']['meta']['node_fields'])])
    del old
    data=read('end')
    m=data['snapshot']['meta']
    f=m['node_fields']
    n,e,s=data['nodes'],data['edges'],data['strings']
    w=len(f)
    assert f[:3]==['type','name','id'] and m['edge_fields']==['type','name_or_index','to_node']
    types=m['edge_types'][0]
    starts=array('I',[0])
    for count in n[f.index('edge_count')::w]:
        starts.append(starts[-1]+count*3)
    todo=deque([0])
    prev={0:None}
    def name(i):
        return s[n[i+1]][:90]
    shown=0
    while todo:
        i=todo.popleft()
        if n[i+2] not in ids and ('ButtonElement' in name(i) or 'button ' in name(i)) and n[i+f.index('detachedness')]==2:
            line=[name(i)]
            j=i
            while j:
                j,k=prev[j]
                label=e[k+1] if types[e[k]] in ('hidden','element') else s[e[k+1]]
                line.append(f'{name(j)}.{label}')
            print(' -> '.join(line[::-1]))
            shown+=1
            if shown==5:return
        for k in range(starts[i//w],starts[i//w+1],3):
            dst=e[k+2]
            if dst not in prev and types[e[k]]!='weak':
                prev[dst]=(i,k)
                todo.append(dst)
if __name__=='__main__':
    paths(Path(sys.argv[1]))
