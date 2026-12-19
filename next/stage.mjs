import {rmSync, cpSync, readFileSync, writeFileSync, mkdirSync} from 'node:fs'
import {build} from 'vite'
import {stripExam} from '../desktop/build/strip-exam.mjs'

process.chdir(import.meta.dirname)
const exam = process.argv.includes('--exam')
const out = exam ? 'dist-exam' : 'dist'
const result = await build({
  publicDir:false,
  define:{'process.env.NODE_ENV':'"production"'},
  build:{write:false,lib:{entry:'main.ts',name:'NKDB4',formats:['iife']}}
})
rmSync(out,{force:true,recursive:true})
mkdirSync(out,{recursive:true})
for (const name of ['assets','webmanifest.json','sw.js','README.md','index.html'])
  cpSync('../'+name,out+'/'+name,{recursive:true})
writeFileSync(out+'/assets/js/version.js',"self.DEEPDB_VERSION = '4.0.0-alpha.1';\n")
if (exam) stripExam(out)
// Load the new UI only when the existing lazy editor entry point is requested.
const er=out+'/assets/js/er.js'
writeFileSync(er,result[0].output[0].code+';\n'+readFileSync(er,'utf8'))
