import {rmSync, cpSync, readFileSync, writeFileSync, mkdirSync} from 'node:fs'
import {build} from 'vite'
import {mountViews} from './controllers.mjs'
import {stripExam} from '../desktop/build/strip-exam.mjs'

process.chdir(import.meta.dirname)
const exam = process.argv.includes('--exam')
const out = exam ? 'dist-exam' : 'dist'
const compile = (entry,plugins=[]) => build({
  plugins,
  publicDir:false,
  define:{__EXAM__:JSON.stringify(exam),'process.env.NODE_ENV':'"production"'},
  build:{write:false,lib:{entry,name:'NKDB4',formats:['iife']}}
})
rmSync(out,{force:true,recursive:true})
mkdirSync(out,{recursive:true})
for (const name of ['assets','webmanifest.json','sw.js','README.md','index.html'])
  cpSync('../'+name,out+'/'+name,{recursive:true})
writeFileSync(out+'/assets/js/version.js',"self.DEEPDB_VERSION = '4.0.0-alpha.1';\n")
if (exam) stripExam(out)
const layouts=mountViews(out,exam)
const [result,disk]=await Promise.all([compile("main.ts",[layouts]),compile("disk.ts")])
// One shared runtime for all tools. The landing page does not load it.
writeFileSync(out+'/assets/js/next.js',result[0].output[0].code)
const app=out+'/assets/js/app.js'
const hook='const list = (route && route.scripts) || [];'
const source=readFileSync(app,'utf8')
if(!source.includes(hook))throw Error('Missing tool loader')
writeFileSync(app,source.replace(hook,hook.replace('const','let')+
  " if(list.some(x=>/\\/(studio|er|ra|noer|translater)\\.js$/.test(x)))list=['assets/js/next.js',...list];"))
const sw=out+'/sw.js'
writeFileSync(sw,readFileSync(sw,'utf8').replace("'version', 'changelog'","'version', 'next', 'changelog'"))

// On desktop the router must not read drafts until migration is verified.
for(const name of ['workspace','app','site-update']){
  const path=out+'/assets/js/'+name+'.js'
  const prefix=name==='workspace'?'if(window.isTauri){'+disk[0].output[0].code+'}\n':''
  const failed=name==='workspace'?"document.getElementById('view').textContent='Cannot open local projects. Original data preserved. / Impossibile aprire i progetti. Dati originali conservati. / 本机项目无法打开，原数据已保留。'":''
  writeFileSync(path,prefix+';((start)=>{if(window.nkReady)window.nkReady.then(start,()=>{'+failed+'});else start()})(()=>{\n'+readFileSync(path,'utf8')+'\n});\n')
}
