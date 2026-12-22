/** Settings contain no authentication data. Existing bindings default to smart. */
export type Policy='manual'|'smart'
export type HistoryPolicy='local'|'manual'|'all'
export type Translate=(en:string,it:string,zh:string)=>string
export interface SyncPrefs {policy?:Policy, history?:HistoryPolicy, temporary?:boolean}
export function choices<T extends string>(parent:HTMLElement, title:string, items:readonly [T,string][], selected:T){
  const label=document.createElement('label')
  const select=document.createElement('select')
  label.append(title,select)
  for(const [key,text] of items)select.add(new Option(text,key,false,key===selected))
  parent.append(label)
  return select
}
export function connectionOptions(host:HTMLElement,t:Translate,prefs:SyncPrefs={}){
  const group=document.createElement('div')
  group.className='ws-private'
  host.append(group)
  const policy=choices<Policy>(group,t('Sync mode','Sincronizzazione','同步模式'),[
    ['manual',t('Manual','Manuale','手动同步')],['smart',t('Smart · two-way','Automatica bidirezionale','智能双向同步')]
  ],prefs.policy||'manual')
  const history=choices<HistoryPolicy>(group,t('Version history','Cronologia','历史版本'),[
    ['local',t('Local only · off in cloud','Solo locale · disattivata sul cloud','仅本地 · 关闭云端共享')],['manual',t('Manual saves','Salvataggi manuali','手动保存版本')],
    ['all',t('All saves','Tutti i salvataggi','全部保存版本')]
  ],prefs.history||'manual')
  const remember=choices(group,t('Access','Accesso','授权'),[
    ['session',t('This session','Questa sessione','本次会话')],['device',t('Remember on this device','Ricorda sul dispositivo','记住此设备')]
  ],prefs.temporary===false?'device':'session')
  if(!crypto.subtle){
    remember.value='session'
    remember.disabled=true
    remember.title=t('Use HTTPS or localhost to remember access.','Usa HTTPS o localhost per ricordare gli accessi.','需 HTTPS 或 localhost 才可记住授权。')
  }
  return {group,policy,history,remember,read:():SyncPrefs=>({policy:policy.value as Policy,history:history.value as HistoryPolicy,temporary:remember.value!=='device'})}
}
export function syncError(code:number,t:Translate){
  if(code===400)return t('Check the URL, credentials and remote ID (letters, digits, - or _).','Verifica URL, credenziali e ID remoto (lettere, numeri, - o _).','请检查地址和凭据，远端标识仅限英文字母、数字、短横线或下划线。')
  if(code===412)return t('Cloud conflict. Review both copies.','Conflitto cloud. Confronta le copie.','云端有不同的修改，请核对两个版本。')
  if(code===401||code===403)return t('Check the token and access rights.','Verifica il token e i permessi.','请检查授权与访问权限。')
  if(code===404)return t('Remote file missing. Check the path.','File remoto assente. Controlla il percorso.','找不到云端文件，请检查路径。')
  if(code===413||code===507)return t('Check the file size and available space.','Controlla le dimensioni e lo spazio disponibile.','请检查文件大小和可用空间。')
  if(code===422)return t('Invalid cloud file. No data replaced.','File cloud non valido. Nessun dato sostituito.','云端文件损坏，已保留原始数据。')
  if(code===428)return t('The server must expose strong ETags for safe writes.','Per scritture sicure il server deve esporre ETag forti.','安全写入需要服务器提供强 ETag。')
  if(code===409)return t('Connection changed. Reopen the workspace.','Connessione cambiata. Riapri lo spazio.','连接已改变，请重新打开工作区。')
  if(!navigator.onLine)return t('Waiting for network','In attesa della rete','等待网络')
  return t('Connection failed. Check the endpoint, HTTPS and CORS.','Connessione non riuscita. Controlla indirizzo, HTTPS e CORS.','连接失败，请检查服务器地址、HTTPS 和跨域配置。')
}
