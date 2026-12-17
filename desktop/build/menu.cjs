const {app,Menu,shell}=require('electron');
module.exports=win=>{
  const send=key=>win.webContents.executeJavaScript(`window.dispatchEvent(new CustomEvent('nkdb:menu',{detail:'${key}'}))`);
  const edit=(redo)=>win.webContents.executeJavaScript(`(() => {
    const input=document.activeElement;
    if(input?.matches('input,textarea,[contenteditable=true]'))return document.execCommand('${redo?'redo':'undo'}');
    document.dispatchEvent(new KeyboardEvent('keydown',{key:'z',metaKey:true,shiftKey:${redo},bubbles:true,cancelable:true}));
  })()`);
  const menu=Menu.buildFromTemplate([
    {role:'appMenu'},
    {label:'File',submenu:[
      {label:'Projects',accelerator:'Cmd+O',click:()=>send('projects')},
      {label:'Save',accelerator:'Cmd+S',click:()=>send('save')},
      {label:'Export Project',accelerator:'Cmd+Shift+S',click:()=>send('export')},
      {type:'separator'},{role:'close'}]},
    {label:'Edit',submenu:[
      {label:'Undo',accelerator:'Cmd+Z',click:()=>edit(false)},
      {label:'Redo',accelerator:'Cmd+Shift+Z',click:()=>edit(true)},
      {type:'separator'},{role:'cut'},{role:'copy'},{role:'paste'},{role:'selectAll'}]},
    {role:'viewMenu'},{role:'windowMenu'},
    {role:'help',submenu:[{label:'NKDB '+app.getVersion()+' · Releases',click:()=>shell.openExternal('https://github.com/NyxKy-N/NKDB/releases/latest')}]}
  ]);
  Menu.setApplicationMenu(menu);
};
