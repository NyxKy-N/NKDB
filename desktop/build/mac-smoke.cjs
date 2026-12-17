const { _electron }=require('../dist/qa/node_modules/playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const root=process.argv[2];
const version=require('../package.json').version;
(async()=>{
  const apps=[], dirs=new Set();
  try{
    for(const name of ['NKDB','NKDB Exam']){
      const app=await _electron.launch({executablePath:root+'/'+name+'.app/Contents/MacOS/'+name,timeout:45000});
      apps.push(app);
      app.process().stderr.on('data',d=>console.log(d.toString().slice(0,200)));
      const page=await app.firstWindow();
      page.on('pageerror',e=>console.error('renderer error',e.message));
      page.setDefaultTimeout(12000);
      await page.waitForFunction(()=>!!window.WS && !!window.DDB);
      await page.waitForLoadState('domcontentloaded');
      for(let i=0;i<60;i++){
        if(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0]?.isVisible()))break;
        await page.waitForTimeout(250);
      }
      const info=await app.evaluate(({app,Menu,BrowserWindow})=>({
        dir:app.getPath('userData'),version:app.getVersion(),arch:process.arch,
        menu:Menu.getApplicationMenu().items.map(i=>i.label),
        visible:BrowserWindow.getAllWindows()[0].isVisible()
      }));
      console.log(name,info);
      assert.equal(info.version,version);
      assert(info.dir.endsWith('/'+name));
      assert(info.menu.includes('File') && info.visible);
      dirs.add(info.dir);
      assert.equal(await page.evaluate(()=>window.NKDB_EDITION==='exam'),name==='NKDB Exam');
      const value=await page.evaluate(()=>localStorage.getItem('mac-isolation'));
      assert(!value || value===name);
      await page.evaluate(n=>localStorage.setItem('mac-isolation',n),name);
      await page.evaluate(()=>location.hash='#/tools/er');
      const add=page.locator('[data-act=add-entity]').first();
      await add.waitFor();
      await page.waitForTimeout(500);
      const count=await page.locator('.er-entity').count();
      await add.click();
      await page.locator('body').evaluate(()=>document.activeElement?.blur());
      await page.waitForTimeout(450);
      const invoke=async accelerator=>app.evaluate(({Menu},key)=>{
        const item=Menu.getApplicationMenu().items.flatMap(i=>i.submenu?.items||[]).find(i=>i.accelerator===key);
        if(!item) throw Error(key);
        item.click();
      },accelerator);
      console.log('Checking menu commands',name);
      await invoke('Cmd+Z');
      await page.waitForFunction(n=>document.querySelectorAll('.er-entity').length===n,count);
      console.log('Undo OK');
      await invoke('Cmd+Shift+Z');
      await page.waitForFunction(n=>document.querySelectorAll('.er-entity').length===n+1,count);
      console.log('Redo OK');
      await invoke('Cmd+S');
      await page.waitForFunction(async n=>(await WS.pack()).history.some(h=>h.manual && h.obj.data.er.model.entities.length===n+1),count);
      console.log('Manual save OK');
      const file=await page.evaluate(()=>WS.pack());
      const path=process.env.RUNNER_TEMP+'/sample.nkdb';
      if(name==='NKDB')fs.writeFileSync(path,JSON.stringify(file));
      const data=JSON.parse(fs.readFileSync(path,'utf8'));
      assert(await page.evaluate(async data=>{
        const id=await WS.create('Compatibility',data,null);
        const copy=await WS.readProject(id);
        return JSON.stringify(copy.data)===JSON.stringify(data.data);
      },data));
      await invoke('Cmd+O');
      await page.locator('.ws-tabs').waitFor();
      await page.waitForFunction(()=>!!window.NKStorage);
      await page.locator('[data-do="new"]').click();
      await page.locator('dialog[open] input').waitFor();
      await page.keyboard.press('Escape');
      assert(await page.evaluate(()=>typeof DDB.room.saveTogether==='function' && typeof NKStorage.cloud==='function'));
    }
    assert.equal(dirs.size,2);
  } finally {for(const app of apps.reverse())await app.close();}
})().catch(err=>{console.error(err);process.exit(1)});
