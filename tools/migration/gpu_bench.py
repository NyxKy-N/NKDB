"""Serial cold benchmark. Each pair alternates A/B then B/A on fresh Chrome profiles."""
import os,subprocess,sys,json
from pathlib import Path
out=Path('test-results/refactor5')/sys.argv[1]
out.mkdir(exist_ok=False)
def batch(tag,route,rounds,ports,warm=False):
    env=dict(os.environ,EDITOR=route,BASE_PORT=str(ports[0]),AFTER_PORT=str(ports[1]),ROUNDS=str(rounds),DPR='2')
    for key in ['WARM','RESTART_PROFILE','NO_WORKER','MAIN_GL','HEADED']:
        env.pop(key,None)
    if warm:env['WARM']='1'
    with (out/(tag+'.log')).open('wb') as log,(out/(tag+'.jsonl')).open('wb') as raw:
        status=subprocess.call([sys.executable,'-u','tools/migration/frames.py','before','after'],stdout=log,stderr=raw,env=env)
    print(tag,status,flush=True)
    return status
pair=(int(os.getenv('BASE_PORT','4523')),4518)
codes=[batch('pair','er',int(os.getenv('ER_ROUNDS','10')),pair)]
if pair[0]==4523:codes.append(batch('prior','er',1,(4517,4521)))
for route in ['ra','projects','report','noer','translater']:
    codes.append(batch(route,route,int(os.getenv('OTHER_ROUNDS','1')),pair))
codes.append(batch('warm','er',int(os.getenv('WARM_ROUNDS','1')),pair,True))
if pair[0]==4523:codes.append(batch('priorwarm','er',1,(4517,4521),True))
sys.exit(int(any(codes)))
