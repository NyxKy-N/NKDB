import {packShell} from './shell-build.mjs'
import {rmSync, cpSync, readFileSync, writeFileSync, mkdtempSync, renameSync, existsSync, readdirSync, mkdirSync, lstatSync, unlinkSync, rmdirSync} from 'node:fs'
import {build,transformWithEsbuild} from 'vite'
import {mountViews} from './controllers.mjs'
import {stripExam} from '../desktop/build/strip-exam.mjs'

process.chdir(import.meta.dirname)
const exam = process.argv.includes('--exam')
const destination = exam ? 'dist-exam' : 'dist'
const compile = (entry,plugins=[],editor=false) => build({
  plugins,
  publicDir:false,
  define:{__NEXT__:'true',__EXAM__:JSON.stringify(exam),'process.env.NODE_ENV':'"production"'},
  build:{rollupOptions:editor?{external:["vue"],output:{globals:{vue:"nkVue"}}}:{},write:false,lib:{entry,name:'NKDB4',formats:['iife']}}
})
// Keep serving the last successful preview while both bundles compile.
const stage=mkdtempSync('.nk-stage-')
const out=stage+'/ready'
try {
  await prepare()
  if(!existsSync(destination))renameSync(out,destination)
  else await install(out,destination)
} finally {
  if(!existsSync(stage+'/old'))rmSync(stage,{force:true,recursive:true,maxRetries:3})
}

// Windows directory watchers can prevent renaming the whole preview.
// Rename complete files on the same volume, leaving unchanged assets alone.
async function install(from,to){
  if(lstatSync(to).isSymbolicLink())throw Error('Unexpected output link '+to)
  const existing=new Set(readdirSync(to))
  const files=readdirSync(from,{withFileTypes:true})
  const priority=name=>name==='next.js'?-1:['index.html','app.js','sw.js'].includes(name)?1:0
  files.sort((a,b)=>priority(a.name)-priority(b.name))
  for(const entry of files){
    const src=from+'/'+entry.name,dst=to+'/'+entry.name
    const present=existing.delete(entry.name)
    if(present&&lstatSync(dst).isSymbolicLink())throw Error('Unexpected output link '+dst)
    if(entry.isDirectory()){
      if(!present)mkdirSync(dst)
      await install(src,dst)
    }else if(!present||!readFileSync(src).equals(readFileSync(dst))){
      for(let attempt=0;;attempt++){
        try {renameSync(src,dst);break}
        catch(error){
          if(process.platform==='win32'&&present&&attempt===5&&error.code==='EPERM'){
            // Some Windows volumes reject replacing an existing target.
            const backup=stage+'/old'
            renameSync(dst,backup)
            try {renameSync(src,dst)}
            catch(failure){renameSync(backup,dst);throw failure}
            unlinkSync(backup)
            break
          }
          if(attempt>=6||!['EBUSY','EPERM','EACCES'].includes(error.code))throw error
          await new Promise(resolve=>setTimeout(resolve,30*2**attempt))
        }
      }
    }
  }
  for(const name of existing){
    const stale=to+'/'+name
    if(lstatSync(stale).isFile())unlinkSync(stale)
    else if(stale===destination+'/assets/img/shots'&&lstatSync(stale).isDirectory()){
      // Upgrade existing development outputs without traversing arbitrary folders.
      const shots=readdirSync(stale,{withFileTypes:true})
      if(!shots.every(e=>e.isFile()&&/^(designer|translater|designqt|noer)\.png$/.test(e.name)))
        throw Error('Unexpected files inside '+stale)
      for(const entry of shots)unlinkSync(stale+'/'+entry.name)
      rmdirSync(stale)
    }
    else throw Error('Unexpected output directory or link '+stale)
  }
}

async function prepare(){
  // The legacy static distribution remains a 3.x fixture. The 4.x application
  // needs its shared UI fonts, but not the old gallery, scripts or screenshots.
  cpSync('../assets',out+'/assets',{recursive:true,filter:path=>
    !/\/assets\/(?:js\/home-alt\.js|css\/home-alt\.css|img\/shots)$/.test(path.replaceAll('\\','/'))})
  for (const name of ['webmanifest.json','sw.js','README.md','LICENSE.md','THIRD_PARTY_NOTICES.txt'])cpSync('../'+name,out+'/'+name)
  const fonts=readFileSync('../assets/css/home-alt.css','utf8').match(/@font-face\s*\{[^}]*\}/g)
  if(!fonts?.length)throw Error('Missing shared UI fonts')
  writeFileSync(out+'/assets/css/fonts.css',fonts.join('\n')+'\nbody[data-route="home"] .app-header{display:none!important}')
  writeFileSync(out+'/sw.js',readFileSync('../sw.js','utf8').replace("'./assets/css/info.css',","'./assets/css/info.css','./assets/css/bundle.css',"))
  writeFileSync(out+'/index.html',readFileSync('../index.html','utf8').replace('assets/css/home-alt.css','assets/css/fonts.css'))
  const landing=out+'/assets/landing'
  for(const name of ['main.js','gallery.js','covers.js','gallery-worker.js','lens.js','style.css','responsive.css','polish.css','language.css','glass.css'])
    cpSync('../preview-motion/'+name,landing+'/'+name)
  for(const name of ['gsap/dist/gsap.min.js','gsap/dist/ScrollTrigger.min.js','lenis/dist/lenis.min.js','lenis/LICENSE'])
    cpSync('node_modules/'+name,landing+'/vendor/'+name)
  const html=readFileSync('../preview-motion/index.html','utf8')
    .replace('href=fonts.css','href=../css/fonts.css')
    .replaceAll('src=node_modules/','src=vendor/')
  cpSync('../preview-motion/hd',landing+'/hd',{recursive:true})
  const version=JSON.parse(readFileSync('package.json','utf8')).version
  writeFileSync(landing+'/index.html',html.replace('<html ',`<html data-version="${version}" `))
  writeFileSync(out+'/assets/js/version.js',`self.DEEPDB_VERSION = '${version}'; self.NKDB_NEXT=true;\n`)
  if(existsSync('geometry/relax.wasm'))cpSync('geometry/relax.wasm',out+'/assets/js/relax.wasm')
  cpSync('node_modules/animejs/LICENSE.md',out+'/assets/js/motion.js.LEGAL.txt')
  const editors=['er','translater','ra','noer']
  if (exam) stripExam(out,new Set([...editors,'studio','workspace','live','app','core']))
  await Promise.all([...editors,"edge-worker","layout-worker",...(exam?[]:["fd-worker"]),"json-worker","recovery","motion","changelog","live","app","site-update","core","i18n",...(exam?[]:["er-schema"])].map(async name=>{
    const [bundle]=await compile(editors.includes(name)?name+'-controller.ts':name+'.ts',[],true)
    writeFileSync(out+'/assets/js/'+name+'.js',bundle.output[0].code)
  }))
  // Compress only the built styles. Keep the approved landing stylesheet and
  // theme variables byte-for-byte, and preserve declaration order and licences.
  for(const name of ['studio','editorial-ui','style','info']){
    const file=out+'/assets/css/'+name+'.css'
    const css=await transformWithEsbuild(readFileSync(file,'utf8'),file,{
      loader:'css',minifyWhitespace:true,legalComments:'inline'
    })
    if(css.warnings.length)throw Error('CSS transform failed: '+file)
    writeFileSync(file,css.code)
  }
  const layouts=mountViews(out,exam)
  const [result,studioBundle,disk,services,router,minimap]=await Promise.all([compile("main.ts",[layouts]),compile("studio.ts",[],true),compile("disk.ts"),compile("workspace-controller.ts"),compile("router.ts"),compile("minimap.ts")])
  // One shared runtime for all tools. The landing page does not load it.
  writeFileSync(out+'/assets/js/next.js',result[0].output[0].code)
  // Keep Projects/Report/Settings code out of next.js; preserve the Docker capability marker verbatim.
  writeFileSync(out+'/assets/js/studio.js',studioBundle[0].output[0].code+'\n;(() => {\n  const dockerDAV = false; // Docker capability\n  WS.mountStudio(dockerDAV)\n})();\n')
  writeFileSync(out+'/assets/js/router.js',router[0].output[0].code)
  writeFileSync(out+'/assets/js/minimap.js',minimap[0].output[0].code)
  unlinkSync(out+'/assets/js/board.js')

  // On desktop the router must not read drafts until migration is verified.
  for(const name of ['workspace','app','site-update']){
    const path=out+'/assets/js/'+name+'.js'
    const prefix=name==='workspace'?';if(window.isTauri){'+disk[0].output[0].code+'}\n':''
    const failed=name==='workspace'?"document.getElementById('view').textContent='Cannot open local projects. Original data preserved. / Impossibile aprire i progetti. Dati originali conservati. / 本机项目无法打开，原数据已保留。'":''
    const runtime=name==='workspace'?services[0].output[0].code:readFileSync(path,'utf8')
    writeFileSync(path,prefix+';((start)=>{if(window.nkReady)window.nkReady.then(start,()=>{'+failed+'});else start()})(()=>{\n'+runtime+'\n});\n')
  }
  const [preload]=await compile('room-preload.ts')
  const boot=out+'/assets/js/boot.js'
  writeFileSync(boot,readFileSync(out+'/assets/js/network.js','utf8')+';\n'+preload.output[0].code+';\n'+readFileSync(boot,'utf8'))
  const theme=out+'/assets/css/theme.css'
  const mergedTheme=[theme,landing+'/language.css','controls.css',landing+'/glass.css'].map(f=>readFileSync(f,'utf8')).join('\n')
  const minTheme=await transformWithEsbuild(mergedTheme,theme,{loader:'css',minifyWhitespace:true,legalComments:'inline'})
  if(minTheme.warnings.length)throw Error('CSS transform failed: '+theme)
  writeFileSync(theme,minTheme.code)
  const bundleCss=['style','editorial-ui','studio','theme'].map(n=>readFileSync(out+'/assets/css/'+n+'.css','utf8')).join('\n')
  writeFileSync(out+'/assets/css/bundle.css',bundleCss)
  await packShell(out)
  const index=out+'/index.html'
  const indexHtml=readFileSync(index,'utf8')
    .replace("['sync.min','er-schema','er','peerjs.min']","['next','minimap','er','sync.min','peerjs.min']")
    .replace('<script src="assets/js/network.js"></script>\r\n<script src="assets/js/boot.js"></script>','<script src="assets/js/boot.js"></script>')
    .replace('<script src="assets/js/network.js"></script>\n<script src="assets/js/boot.js"></script>','<script src="assets/js/boot.js"></script>')
    .replace(/<link rel="stylesheet" href="assets\/css\/style\.css">[\s\S]*?<link rel="stylesheet" href="assets\/css\/theme\.css">/,'<link rel="stylesheet" href="assets/css/bundle.css"><link rel="stylesheet" href="assets/css/fonts.css">')
    .replace('<body>',()=>'<body>\n'+readFileSync('welcome.html','utf8'))
  writeFileSync(index,indexHtml)
  const history=out+'/assets/data/changelog.json'
  const catalog=JSON.parse(readFileSync(history,'utf8'))
  const entry=JSON.parse(readFileSync('release-4.json','utf8'))
  const groups=JSON.parse(readFileSync('upgrade-notes.ts','utf8').split('export const upgradeNotes = ')[1])
  const text=lang=>groups[lang].map(({title,items})=>title+' · '+items.join(' '))
  const {categories,titles,...release}=entry
  release.changes=text('en').map((text,i)=>({category:categories[i],text}))
  release.translations=Object.fromEntries(Object.entries(titles).map(([lang,title])=>[lang,{title,changes:text(lang)}]))
  const patch=JSON.parse(readFileSync('release-patch.json','utf8'))
  if(patch.version!==version)throw Error('Missing changelog for '+version)
  const archive=JSON.parse(readFileSync('release-archive.json','utf8'))
  const current=[patch,...archive,release]
  const versions=new Set(current.map(r=>r.version))
  catalog.releases=[...current,...catalog.releases.filter(r=>!versions.has(r.version))]
  writeFileSync(history,JSON.stringify(catalog))
  writeFileSync(out+'/assets/data/offline-history.js','window.NKOfflineHistory = '+JSON.stringify(catalog)+';')
}
