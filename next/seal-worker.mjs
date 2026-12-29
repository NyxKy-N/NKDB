import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import privateServer from '../docker/private-server.cjs'

// Evaluate only the local static list, after the Exam and Companion passes.
// The deployed worker has no separate manifest request that can race a rollout.
export function sealWorker(out,revision){
  const file=out+'/sw.js'
  const source=readFileSync(file,'utf8')
  const versionFile=out+'/assets/js/version.js'
  const version=readFileSync(versionFile,'utf8')+"self.NKDB_BUILD='"+revision+"';\n"
  writeFileSync(versionFile,version)
  const list=source.slice(source.indexOf('const shell = ['),source.indexOf('const shellURLs'))
  const paths=runInNewContext(version+'\n'+list+'\nshell',{self:{}},{timeout:2000})
  const integrity={}
  const sri=data=>'sha256-'+createHash('sha256').update(data).digest('base64')
  for(const path of paths){
    if(!/^\.\/[\w./-]*$/.test(path)||path.includes('..'))throw Error('Invalid offline path')
    const data=readFileSync(out+'/'+(path==='./'?'index.html':path.slice(2)))
    integrity[path]=sri(data)
    if(path==='./assets/js/studio.js'&&data.includes('const dockerDAV = false; // Docker capability'))
      integrity[path]+=' '+sri(privateServer(data.toString()))
  }
  const code=source.replace('BUILD_REVISION',revision)
    .replace('/* BUILD_INTEGRITY */ null',JSON.stringify(integrity))
    .replace("importScripts('./assets/js/version.js');",version)
  if(!code.includes(integrity['./index.html'])||!code.includes(revision))
    throw Error('Offline worker seal missing')
  writeFileSync(file,code)
}
