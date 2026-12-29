import {createHash} from 'node:crypto'
import {packShell} from './shell-build.mjs'
import {sealWorker} from './seal-worker.mjs'
import {rmSync, cpSync, readFileSync, writeFileSync, mkdtempSync, renameSync, existsSync, readdirSync, mkdirSync, lstatSync, unlinkSync, rmdirSync} from 'node:fs'
import {build,loadEnv,transformWithEsbuild} from 'vite'
import postcss from 'postcss'
import {mountViews} from './controllers.mjs'
import {stripExam} from '../desktop/build/strip-exam.mjs'

process.chdir(import.meta.dirname)
const exam = process.argv.includes('--exam')
const env=loadEnv('production',process.cwd(),'VITE_SUPABASE_')
const clientUrl=env.VITE_SUPABASE_URL
const clientKey=env.VITE_SUPABASE_PUBLISHABLE_KEY
if(!exam&&((clientUrl||clientKey)&&(!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(clientUrl)||!/^sb_publishable_[\w-]+$/.test(clientKey))))throw Error('Invalid public Supabase configuration')
// A concurrent verification run must not change the build served to an
// existing browser suite. Never install over a caller-provided directory.
const isolated = process.argv.includes('--isolated')
if(isolated)mkdirSync('../test-results/refactor5',{recursive:true})
const edition = exam ? 'dist-exam' : 'dist'
const destination = isolated ? mkdtempSync('../test-results/refactor5/check-')+'/'+edition : edition
// Changing one toolbar media query can invalidate the whole document, including
// thousands of SVG labels. Match those widths on the root container so only
// dependent controls need restyling. Keep screen, height and pointer gates
// outside the width query. Standalone landing and phone CSS are separate.
const toolbarWidths = new Set([
  '(max-width:1180px)', '(max-width:1150px)', '(min-width:1120px)',
  '(min-width:761px) and (max-width:1100px)', '(max-width:1100px)',
  '(min-width:1050px)', 'screen and (min-width:1040px)',
  '(min-width:1001px)', '(max-width:1000px)',
  '(max-width:1024px)', '(min-width:1025px)',
  '(min-width:641px) and (max-width:1024px)', '(min-width:701px) and (max-width:1024px)',
  '(max-width:1024px) and (min-width:901px)', 'screen and (min-width:641px) and (max-width:1024px)',
  'screen and (max-height:580px) and (max-width:1024px)',
  'screen and (max-width:1024px), screen and (pointer:coarse)'
])
const viewportQueries = {
  postcssPlugin:'nk-toolbar-queries',
  Once(root){
    const queries=[]
    root.walkAtRules('media',rule=>{queries.push(rule)})
    for(const rule of queries){
      const query=rule.params.replace(/:\s+/g,':').replace(/\)\s*and\s*\(/g,') and (').replace(/,\s*/g,', ')
      // A container cannot query its own width.
      if(!toolbarWidths.has(query)||rule.nodes?.some(n=>n.selector?.includes(':root')))continue
      const [primary,alternative]=query.split(', ')
      const screen=primary.match(/^screen(?: and \(max-height:580px\))?/)?.[0]
      const width=screen?primary.slice(screen.length+5):primary
      const container=rule.clone({name:'container',raws:{...rule.raws,afterName:' '},params:'nk-viewport '+width})
      const fallback=postcss.atRule({name:'supports',params:'not (container-type:inline-size)'}).append(rule.clone())
      const scoped=screen?postcss.atRule({name:'media',params:screen}).append(container):container
      if(alternative)rule.before(rule.clone({params:alternative}))
      rule.replaceWith(scoped,fallback)
    }
  }
}
const compile = (entry,plugins=[],editor=false) => build({
  css:{postcss:{plugins:[viewportQueries]}},
  plugins:[...plugins,...(editor?[{
    name:'shared-react-root',enforce:'pre',
    resolveId(id){if(id==='./react-ui')return {id:'nkdb-ui',external:true}}
  }]:[]),{name:'public-auth-config',transform(code,id){
    if(!exam&&clientUrl&&id.endsWith('/device-sync/public-config.js'))return 'export const endpoint='+JSON.stringify(clientUrl)+',publishable='+JSON.stringify(clientKey)
  }}],
  publicDir:false,
  define:{__NEXT__:'true',__EXAM__:JSON.stringify(exam),'process.env.NODE_ENV':'"production"'},
  build:{rollupOptions:editor?{output:{globals:{'nkdb-ui':'nkUI'}}}:{},write:false,lib:{entry,name:'NKDB4',formats:['iife']}}
})
// Keep serving the last successful preview while both bundles compile.
const stage=mkdtempSync('.nk-stage-')
const out=stage+'/ready'
try {
  await prepare()
  // Even same-version rebuilds get independent offline caches. Include
  // the worker itself and all staged resources, in deterministic order.
  const revision=createHash('sha256')
  for(const name of readdirSync(out,{recursive:true}).sort()){
    const file=out+'/'+name
    if(lstatSync(file).isFile())revision.update(name.replaceAll('\\','/')).update(readFileSync(file))
  }
  sealWorker(out,revision.digest('hex').slice(0,16))
  if(!existsSync(destination))renameSync(out,destination)
  else await install(out,destination)
  if(isolated)console.log('Verification build',destination)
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
  for (const name of ['favicon.ico','webmanifest.json','sw.js','README.md','LICENSE.md','THIRD_PARTY_NOTICES.txt'])cpSync('../'+name,out+'/'+name)
  const licenses=['react/LICENSE','react-dom/LICENSE','react-router/LICENSE.md','zustand/LICENSE','motion/LICENSE.md']
  const legalPath=out+'/THIRD_PARTY_NOTICES.txt'
  writeFileSync(legalPath,[readFileSync(legalPath,'utf8'),...licenses.map(file=>file+'\n'+readFileSync('node_modules/'+file,'utf8'))].join('\n'))
  const fonts=readFileSync('../assets/css/home-alt.css','utf8').match(/@font-face\s*\{[^}]*\}/g)
  if(!fonts?.length)throw Error('Missing shared UI fonts')
  writeFileSync(out+'/assets/css/fonts.css',fonts.join('\n')+'\nbody[data-route="home"] .app-header{display:none!important}')
  writeFileSync(out+'/sw.js',readFileSync('../sw.js','utf8').replace("'./assets/css/info.css',","'./assets/css/info.css','./assets/css/bundle.css',"))
  writeFileSync(out+'/index.html',readFileSync('../index.html','utf8').replace('assets/css/home-alt.css','assets/css/fonts.css'))
  const landing=out+'/assets/landing'
  for(const name of ['main.js','gallery.js','covers.js','gallery-worker.js','lens.js','style.css','responsive.css','polish.css','tokens.css','language.css','glass.css'])
    cpSync('../preview-motion/'+name,landing+'/'+name)
  for(const name of ['gsap/dist/gsap.min.js','gsap/dist/ScrollTrigger.min.js','lenis/dist/lenis.min.js','lenis/LICENSE'])
    cpSync('node_modules/'+name,landing+'/vendor/'+name)
  // A separate URL prevents cached legacy wordmarks from replacing the square mark.
  cpSync('../assets/img/nkdb-64.png',landing+'/nkdb-12b.png')
  const html=readFileSync('../preview-motion/index.html','utf8')
    .replace('class="nk-brand-mark" src="../assets/img/nkdb-64.png"','class="nk-brand-mark" src="nkdb-12b.png"')
    .replaceAll('../assets/img/nkdb-64.png','../img/nkdb-64.png')
    .replace('href=fonts.css','href=../css/fonts.css')
    .replaceAll('src=node_modules/','src=vendor/')
  cpSync('../preview-motion/hd',landing+'/hd',{recursive:true})
  const version=JSON.parse(readFileSync('package.json','utf8')).version
  // Unpublished builds must never advertise nonexistent binaries.
  const downloads=version.includes('-')?JSON.parse(readFileSync('release-archive.json','utf8'))[0].version:version
  writeFileSync(landing+'/index.html',html.replace('<html ',`<html data-version="${downloads}" `))
  writeFileSync(out+'/assets/js/version.js',`self.DEEPDB_VERSION = '${version}'; self.NKDB_NEXT=true;\n`)
  // Both editions install the geometry solver as part of the offline shell.
  // Leave the last successful output intact if the local build input is absent.
  if(!existsSync('geometry/relax.wasm'))throw Error('Missing geometry/relax.wasm. Run npm --prefix next run wasm from the project root.')
  cpSync('geometry/relax.wasm',out+'/assets/js/relax.wasm')
  cpSync('node_modules/motion/LICENSE.md',out+'/assets/js/motion.js.LEGAL.txt')
  if(!exam){
    for(const file of ['sql-wasm.js','sql-wasm.wasm'])cpSync('node_modules/sql.js/dist/'+file,out+'/assets/js/'+file)
    cpSync('node_modules/sql.js/LICENSE',out+'/assets/js/sql-wasm.js.LEGAL.txt')
    cpSync('sqlite-lab-worker.js',out+'/assets/js/sqlite-lab-worker.js')
  }
  const editors=['er','translater','ra','noer']
  if (exam) stripExam(out,new Set([...editors,'studio','workspace','live','app','core']))
  const computeWorkerPlugin=(isExam)=>({
    name:'nk-compute-worker-env',
    enforce:'pre',
    resolveId(id){
      const norm=id.replaceAll('\\','/')
      if(/(?:^|\/)dialog-motion(?:\.ts)?$/.test(norm))return '\0cw-dialog'
      if(isExam&&/(?:^|\/)(?:tr-import|ddl-parser)(?:\.ts)?$/.test(norm))return '\0cw-exam-tr'
      if(isExam&&/(?:^|\/)er-schema(?:\.ts)?$/.test(norm))return '\0cw-exam-er'
      return null
    },
    load(id){
      if(id==='\0cw-dialog')return 'export const showDialog=()=>{},closeDialog=()=>{};'
      if(id==='\0cw-exam-tr')return 'export function parseDDL(){throw new Error("Disabled in Exam edition")}'
      if(id==='\0cw-exam-er')return 'export function buildSchema(){throw new Error("Disabled in Exam edition")}'
      return null
    }
  })
  await Promise.all([...editors,"aurora-worker","edge-worker","layout-worker",...(exam?[]:["fd-worker"]),"json-worker","compute-worker","recovery","motion","changelog","live","app","site-update","core","i18n",...(exam?[]:["er-schema"])].map(async name=>{
    const isComputeWorker=name==='compute-worker'
    const [bundle]=await compile(editors.includes(name)?name+'-controller.ts':name+'.ts',isComputeWorker?[computeWorkerPlugin(exam)]:[],!isComputeWorker)
    writeFileSync(out+'/assets/js/'+name+'.js',bundle.output[0].code)
  }))
  // The Three runtime lives only in this worker, never the landing shell.
  const [gpu]=await compile('aurora-gpu.js')
  writeFileSync(out+'/assets/js/aurora-gpu.js',gpu.output[0].code)
  for(const [name,file] of Object.entries({'three':'node_modules/three/LICENSE','animejs':'node_modules/animejs/LICENSE.md',
    'animate-ui':'notices/animate-ui.txt','react-bits':'notices/react-bits.txt'}))
    cpSync(file,out+'/assets/js/'+name+'.LEGAL.txt')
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
  const [[preload],[handset],[phone]]=await Promise.all(['room-preload.ts','phone-boot.ts','phone-shell.ts'].map(entry=>compile(entry)))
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
    let runtime=name==='workspace'?services[0].output[0].code:readFileSync(path,'utf8')
    if(name==='workspace'&&!exam){
      const [[device],[web],[qr]]=await Promise.all(['device-integration.js','device-web.js','device-qr.js'].map(entry=>compile(entry)))
      const mobile=out+'/companion'
      mkdirSync(mobile)
      const sdk='node_modules/@supabase/supabase-js/dist/umd/supabase.js'
      cpSync(sdk,mobile+'/supabase.js')
      cpSync(sdk,out+'/assets/js/supabase.js')
      for(const path of [out+'/assets/js',mobile])cpSync('device-sync/auth-return.js',path+'/auth-return.js')
      const qrCode=qr.output[0].code
      const notices=['Supabase JS',readFileSync('node_modules/@supabase/supabase-js/LICENSE','utf8'),'qrcode-generator 2.0.4',
        readFileSync('node_modules/react/LICENSE','utf8').replace(/^Copyright.*$/m,'Copyright (c) 2009 Kazuhiko Arase'),
        'jsQR 1.4.0',readFileSync('node_modules/jsqr/LICENSE','utf8')].join('\n')
      const legal=out+'/THIRD_PARTY_NOTICES.txt'
      writeFileSync(legal,readFileSync(legal,'utf8')+'\n'+notices)
      writeFileSync(mobile+'/NOTICES.txt',notices)
      writeFileSync(out+'/assets/js/device-qr.js',qrCode)
      writeFileSync(mobile+'/device-qr.js',qrCode)
      // Only the hosted web companion uses this entry. Android packages
      // device-sync/ directly and has its own device approval and sync flow.
      writeFileSync(mobile+'/app.js',handset.output[0].code+
        '\n;Promise.resolve(window.nkFormReady).then(()=>{\n'+
        'if(window.nkPhone&&/\\/companion\\/(?:index\\.html)?$/.test(location.pathname)){location.replace("../#/login");return}\n'+
        web.output[0].code+'\n});\n')
      cpSync('device-web.html',mobile+'/index.html')
      const index=out+'/index.html'
      writeFileSync(index,readFileSync(index,'utf8').replace('<head>','<head><meta name="referrer" content="no-referrer"><script src="assets/js/auth-return.js"></script>'))
      writeFileSync(mobile+'/device.css',fonts.join('\n')+'\n'+['../preview-motion/tokens.css','corners.css','aurora.css','device.css'].map(f=>readFileSync(f,'utf8')).join('\n'))
      cpSync('src-tauri/icons/icon.png',mobile+'/icon.png')
      writeFileSync(mobile+'/app.webmanifest',JSON.stringify({name:'NKDB Companion',short_name:'NKDB Sync',display:'standalone',scope:'./',start_url:'./',background_color:'#f6f6fa',theme_color:'#6541bb',icons:[{src:'icon.png',sizes:'512x512',type:'image/png'}]}))
      const digest=createHash('sha256')
      for(const file of readdirSync(mobile).sort())digest.update(readFileSync(mobile+'/'+file))
      writeFileSync(mobile+'/sw.js',readFileSync('device-web-worker.js','utf8').replace('BUILD_HASH',digest.digest('hex').slice(0,16)))
      writeFileSync(out+'/sw.js',readFileSync(out+'/sw.js','utf8').replace("'./assets/css/bundle.css',","'./assets/css/bundle.css','./assets/js/auth-return.js','./assets/js/device-qr.js','./assets/js/device-account.js',"))
      writeFileSync(out+'/assets/js/device-account.js',device.output[0].code)
    }
    writeFileSync(path,prefix+';((start)=>{if(window.nkReady)window.nkReady.then(start,()=>{'+failed+'});else start()})(()=>{\n'+runtime+'\n});\n')
  }
  const boot=out+'/assets/js/boot.js'
  writeFileSync(boot,readFileSync(out+'/assets/js/network.js','utf8')+';\n'+preload.output[0].code+';\n'+readFileSync(boot,'utf8'))
  const theme=out+'/assets/css/theme.css'
  const mergedTheme=[theme,landing+'/tokens.css',landing+'/language.css','corners.css','controls.css','aurora.css',landing+'/glass.css'].map(f=>readFileSync(f,'utf8')).join('\n')
  const minTheme=await transformWithEsbuild(mergedTheme,theme,{loader:'css',minifyWhitespace:true,legalComments:'inline'})
  if(minTheme.warnings.length)throw Error('CSS transform failed: '+theme)
  writeFileSync(theme,minTheme.code)
  const bundleCss=['style','editorial-ui','studio','theme'].map(n=>readFileSync(out+'/assets/css/'+n+'.css','utf8')).join('\n')
  const sheet=bundleCss+(exam?'':'\n'+readFileSync('device.css','utf8'))
  const styles=postcss([viewportQueries]).process(sheet,{from:undefined}).root
  // The legacy header query must still target :root (which cannot use its
  // own container). Isolate that declaration so a drawer breakpoint does
  // not re-evaluate the entire editor stylesheet and all of its keyframes.
  const header=[]
  styles.walkAtRules('media',rule=>{
    const item=rule.first
    if(rule.parent!==styles||rule.params!=='(max-width:1024px)'||rule.nodes.length!==1||
      item?.type!=='rule'||!item.selectors.includes(':root')||item.nodes.length!==1||
      item.first?.prop!=='--header-h')return
    header.push(rule.toString())
    rule.remove()
  })
  writeFileSync(out+'/assets/css/bundle.css',styles.toString()+'\n:root{container:nk-viewport / inline-size}\n')
  await packShell(out,phone.output[0].code)
  const index=out+'/index.html'
  const indexHtml=readFileSync(index,'utf8')
    .replace(/<script>\s*if \(\/\^#/,()=>'<script>\n'+handset.output[0].code+';\nif (!window.nkPhone && /^#')
    .replace(/\['peerjs\.min','sync\.min',(?:'er-schema',)?'er'\]/,"['next','minimap','er','sync.min','peerjs.min']")
    .replace('<script src="assets/js/network.js"></script>\r\n<script src="assets/js/boot.js"></script>','<script src="assets/js/boot.js"></script>')
    .replace('<script src="assets/js/network.js"></script>\n<script src="assets/js/boot.js"></script>','<script src="assets/js/boot.js"></script>')
    .replace(/<link rel="stylesheet" href="assets\/css\/style\.css">[\s\S]*?<link rel="stylesheet" href="assets\/css\/theme\.css">/,'<link rel="stylesheet" href="assets/css/bundle.css"><link rel="stylesheet" href="assets/css/fonts.css">')
    .replace('</head>',()=>header.length?'<style>'+header.join('')+'</style></head>':'</head>')
    .replace('<body>',()=>'<body>\n'+readFileSync('welcome.html','utf8'))
  if(!indexHtml.includes('if (!window.nkPhone && /^#'))throw Error('Missing device check before editor preloads')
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
