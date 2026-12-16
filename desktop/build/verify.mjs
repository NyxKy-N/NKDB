import {extractFile,listPackage} from '@electron/asar';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {normalize} from 'node:path';
import assert from 'node:assert/strict';
const v=JSON.parse(readFileSync('package.json')).version;
for(const edition of process.argv.slice(2).length?process.argv.slice(2):['standard','exam']){
  const exam=edition==='exam',dir='dist/'+edition+'-win-'+v;
  const setup='NKDB-'+(exam?'Exam-':'')+v+'-windows-x64-setup.exe';
  assert.deepEqual(readdirSync(dir).filter(x=>x.endsWith('.exe')),[setup]);
  const asar=dir+'/win-unpacked/resources/app.asar';
  const file=k=>extractFile(asar,normalize(k)).toString();
  const files=listPackage(asar).map(x=>x.replaceAll('\\','/'));
  assert.equal(JSON.parse(file('package.json')).version,v);
  assert.equal(file('main.js').includes('autoUpdater'),!exam);
  assert.equal(file('preload.js').includes('update:install'),!exam);
  assert.equal(file('web/assets/js/version.js').includes("EDITION='exam'"),exam);
  assert.equal(files.some(x=>x.endsWith('/er-schema.js')),!exam);
  assert.equal(files.some(x=>x.includes('electron-updater')),!exam);
  for(const name of ['er','noer','ra','translater','studio','app','live','core']){
    const js=file('web/assets/js/'+name+'.js');
    if(exam)assert.doesNotMatch(js,/ERSCHEMA\.(checks|build)|renderChecks|data-tab="checks"|data-tr="done"|schemaNames|cardHint|sampleModel|translateAll|sqlUnlocked/);
  }
  if(!exam) {
    const update=readFileSync(dir+'/latest.yml','utf8');
    assert(update.includes('path: '+setup));
    assert(update.includes(createHash('sha512').update(readFileSync(dir+'/'+setup)).digest('base64')));
  }else assert(!readdirSync(dir).includes('latest.yml'));
  console.log(edition,files.length,'entries verified',setup);
}
