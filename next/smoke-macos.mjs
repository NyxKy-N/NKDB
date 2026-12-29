// Isolated developer test. Never open an installed user's actual profile.
import {randomUUID} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {accessSync,constants} from 'node:fs'
import {resolve} from 'node:path'

if(process.platform!=='darwin')throw Error('Requires a macOS desktop session')
process.chdir(import.meta.dirname)
accessSync('../desktop/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron',constants.X_OK)
function run(program,args,cwd,config){
  const env={...process.env}
  delete env.TAURI_CONFIG
  delete env.ELECTRON_RUN_AS_NODE
  if(config)env.TAURI_CONFIG=JSON.stringify(config)
  const child=spawnSync(program,args,{cwd,env,stdio:'inherit'})
  if(child.error)throw child.error
  if(child.status!==0)throw Error(program+' failed: '+(child.signal||child.status))
}
const native=resolve('src-tauri')
for(const exam of [false,true]){
  run('npm',['run',exam?'exam':'build'],process.cwd())
  const config={
    // The native reader selects the legacy Exam profile by identifier segment.
    identifier:'app.nkdb.smoke.'+randomUUID().replaceAll('-','')+(exam?'.exam':''),
    app:{windows:[]},
    build:{frontendDist:exam?'../dist-exam':'../dist'}
  }
  if(!exam)run('cargo',['test','--lib'],native,config)
  run('cargo',['run','--example','smoke','--features','tauri/custom-protocol'],native,config)
}
