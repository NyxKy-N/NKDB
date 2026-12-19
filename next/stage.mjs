import {rmSync, cpSync, readFileSync, writeFileSync, mkdirSync} from 'node:fs'
import {build} from 'vite'
import {stripExam} from '../desktop/build/strip-exam.mjs'

process.chdir(import.meta.dirname)
const exam = process.argv.includes('--exam')
const out = exam ? 'dist-exam' : 'dist'
const compile = entry => build({
  publicDir:false,
  define:{__EXAM__:JSON.stringify(exam),'process.env.NODE_ENV':'"production"'},
  build:{write:false,lib:{entry,name:'NKDB4',formats:['iife']}}
})
const result = await compile('main.ts')
rmSync(out,{force:true,recursive:true})
mkdirSync(out,{recursive:true})
for (const name of ['assets','webmanifest.json','sw.js','README.md','index.html'])
  cpSync('../'+name,out+'/'+name,{recursive:true})
writeFileSync(out+'/assets/js/version.js',"self.DEEPDB_VERSION = '4.0.0-alpha.1';\n")
if (exam) stripExam(out)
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
