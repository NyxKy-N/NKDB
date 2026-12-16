import './prepare.mjs';
import {parse} from 'acorn';
import fs from 'node:fs';
import {build, Platform} from 'electron-builder';

const pkg=JSON.parse(fs.readFileSync('package.json'));
fs.mkdirSync('dist',{recursive:true});
const projectDir=fs.mkdtempSync('dist/clean-src-');
const dest=projectDir+'/web';
fs.cpSync('web',dest,{recursive:true});
const restricted=new Set('bridge sample generate complete schema tr reverse ra steps tree catalog latex compare optimize infer stage insert edit'.split(' '));
const ast=s=>parse(s,{ecmaVersion:'latest'});
for(const file of ['app','core','er','noer','ra','studio','translater','workspace']){
  const path=dest+'/assets/js/'+file+'.js';
  let s=fs.readFileSync(path,'utf8');
  const edits=[];
  function walk(n){
    if(!n?.type)return;
    const cut=(v='',node=n)=>edits.push([node.start,node.end,v]);
    if(n.type==='ExpressionStatement' && n.expression.callee?.id?.name==='wireAuthorEasterEgg')return cut();
    if(n.type==='FunctionDeclaration'){
      const id=n.id.name;
      if(['sqlUnlocked','setSqlUnlocked','sampleModel','translateAll','copyExpr','exportExpr'].includes(id))return cut();
      if(['renderSchema','renderExpr','ddlOf','isSqlUnlocked'].includes(id))return cut("{return false;}",n.body);
    }
    if(n.type==='SwitchCase' && ['sample','gen','copy-expr','export-expr','copy-schema','export-sql'].includes(n.test?.value))return cut();
    if(file==='studio' && n.type==='Property' && restricted.has(n.key.name) && n.value.type==='ArrowFunctionExpression')return cut('()=>{}',n.value);
    if(file==='studio' && n.type==='AssignmentExpression' && s.slice(n.left.start,n.left.end)==='pages.bridge')return cut('()=>{}',n.right);
    if(n.type==='CallExpression' && n.callee.property?.name==='sqlUnlocked')return cut('false');
    if(n.type==='IfStatement' && ["act === 'sample'","act === 'translate'"].includes(s.slice(n.test.start,n.test.end))){cut('{}',n.consequent);walk(n.alternate);return;}
    for(const v of Object.values(n))Array.isArray(v)?v.forEach(walk):walk(v);
  }
  walk(ast(s));
  for(const [a,b,v] of edits.reverse())s=s.slice(0,a)+v+s.slice(b);
  s=s.replace(/const SQL_UNLOCK_KEY[^;]+;/,'').replace(/if \(sqlUnlocked\(\)\).*$/m,'')
    .replace(/(setSqlUnlocked|sqlUnlocked): \1,/g,'').replaceAll('data-author-avatar','data-profile-image')
    .replaceAll('DDB.sqlUnlocked &&','false &&');
  ast(s);
  if(/wireAuthorEasterEgg|setSqlUnlocked|devsql|sampleModel\(|translateAll\(|sqlUnlocked\(/.test(s))throw Error(file);
  fs.writeFileSync(path,s);
}
for(const name of ['studio','editorial-ui']){
  const path=dest+'/assets/css/'+name+'.css';
  fs.writeFileSync(path,fs.readFileSync(path,'utf8').replace(/html:not\(\[data-sql-unlock=.1.\]\)/g,'html'));
}
const main=fs.readFileSync('main.js','utf8').replace(/^const .*require\('electron-updater'\);/m,'').replace(/function configureUpdater\(\) \{[\s\S]*?^\}/m,'').replace('17872','17972')
 .replace('    configureUpdater();','').replace('app.isPackaged || !!UPDATE_URL','false')
 .replace(/    ipcMain.handle\('update:check'[\s\S]*?(?=    startServer\(\))/,'');
if(main.includes('ipcMain.handle(\'update:')||main.includes('    configureUpdater();'))throw Error('update isolation');
fs.writeFileSync(projectDir+'/main.js',main);
fs.copyFileSync('preload.js',projectDir+'/preload.js');
const config=pkg.build;
config.appId='app.deepdb.clean';
config.productName=config.nsis.shortcutName='deepDB Clean';
config.extraMetadata={name:'deepdb-clean',productName:config.productName};
config.directories={output:'../clean-win-'+pkg.version,buildResources:'../../build'};
config.win.icon='../../build/icon.png';
config.electronVersion=pkg.devDependencies.electron;
config.npmRebuild=false;
for(const k of ['win','nsis','portable'])config[k].artifactName=config[k].artifactName.replace('deepDB-','deepDB-Clean-');
config.publish=null;
delete pkg.build;
delete pkg.scripts;
delete pkg.devDependencies;
delete pkg.dependencies;
fs.writeFileSync(projectDir+'/package.json',JSON.stringify({...pkg,...config.extraMetadata}));
await build({projectDir,targets:Platform.WINDOWS.createTarget(),config,publish:'never'});
