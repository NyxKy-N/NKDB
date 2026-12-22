import {loadRoomTransport} from './room-transport'
import {roomOverview} from './room-overview'
import {createRoom} from './room-controller'
import {confirmAction,noticeDialog} from './dialog-motion'
import {peerColor,type App,type Cursor,type Entry,type HostEditor,type Room,type Runtime,type Workspace} from './room-types'
declare const window:Runtime, WS:Workspace
const DDB=(window as Runtime & {DDB:App & {room:ReturnType<typeof createRoom>}}).DDB
document.documentElement.classList.toggle('hide-peers', sessionStorage.getItem('ddb-hide-peers') === '1');
let returned=false
const sharedReturn = location.hash.match(
  /^#\/tools\/(translater|noer|ra)\?join=([a-f0-9]{32}\.[a-f0-9]{32})$/,
);
if (sharedReturn) history.replaceState(null, '', '#/tools/er?join=' + sharedReturn[2]);

const invitation = () => location.hash.match(/^#\/tools\/er\?join=([a-f0-9]{32}\.[a-f0-9]{32})$/)?.[1];
let depsPromise:Promise<unknown>|undefined,
  depsScripts:Record<string,Promise<void>>|undefined,
  depsSettled=false;
const dependencies=()=>{
  const scripts=(DDB.collabScripts ||= {});
  if(!depsPromise || depsScripts!==scripts){
    depsScripts=scripts;
    depsSettled=false;
    const p=(depsPromise=loadRoomTransport(scripts));
    void p.then(
      ()=>{if(depsPromise===p)depsSettled=true;},
      ()=>{if(depsPromise===p)depsPromise=undefined;}
    );
  }
  return depsPromise;
};
let roomSessions=0;
function roomMotion(paused:boolean){
  const root=document.documentElement
  if(paused===(root.dataset.roomStatic==='1'))return
  if(paused)root.dataset.roomStatic='1'
  else delete root.dataset.roomStatic
  window.dispatchEvent(new Event('nk:room-motion'))
  if(paused)for(const animation of document.getAnimations())animation.cancel()
}
// Enable static room mode in parallel with the editor on a valid invitation.
// No transport or project data is opened until the guest accepts; declining,
// failing, or navigating away immediately restores motion.
if(invitation())roomMotion(true);
window.addEventListener('hashchange',()=>{
  if(!invitation() && !DDB.room.active && !roomSessions)roomMotion(false);
});

DDB.room=createRoom()
function liveShare(button:HTMLButtonElement,editor:HostEditor) {
  let invite = invitation(),
    previous:string|null|undefined = null;
  let suffix = guestId();
  function guestId() {
    return invite ? '_' + crypto.getRandomValues(new Uint16Array(1))[0].toString(36) : '';
  }
  const t = (zh:string,en:string,it:string) => WS.t(en,it,zh);
  let active:Room|null=null,
    generation = 0,
    joining = false,
    holdingMotion = false,
    guest = !!invite,
    timeout:number|undefined,
    dialog:HTMLDialogElement|undefined;
  function holdMotion(on:boolean){
    if(holdingMotion===on)return;
    holdingMotion=on;
    roomSessions+=on?1:-1;
    if(on)roomMotion(true);
    else if(roomSessions===0 && !DDB.room.active)roomMotion(false);
  }
  // Only transient events belong here. Saved revisions come from the room itself.
  const presence:Entry[] = [];
  let presenceTimer=0,drainTimer=0
  const erCursors=new Set<string>();
  function clearER(){
    for(const id of erCursors)editor.cursor(id,null);
    erCursors.clear();
  }
  let refreshPanel:(()=>void)|undefined
  let closePanel:(()=>void)|undefined;
  let closeOverview:ReturnType<typeof roomOverview>;
  function dismiss(){
    closePanel?.();
    closePanel=undefined;
    dialog?.remove();
    dialog=undefined;
  }
  function recordPresence(what:string,author=''){
    refreshPanel?.()
    presence.unshift({at:Date.now(),author,what});
    if(presence.length>100)presence.pop();
  }
  function stop() {
    generation++;
    clearTimeout(presenceTimer);clearTimeout(drainTimer);
    presenceTimer=drainTimer=0;
    joining = false;
    closeOverview?.();closeOverview=undefined;
    clearTimeout(timeout);
    dismiss();
    clearER();
    const wasActive=!!active
    active?.stop();
    try { DDB.room.end(); } finally { holdMotion(false); }
    active = null;
    window.dispatchEvent(new Event('nkdb:room'));
    button.textContent = 'P2P';
    delete button.dataset.host;
    delete button.dataset.vault;
    delete button.dataset.sync;
    if (invite && location.hash.endsWith('?join=' + invite))
      window.history.replaceState(null, '', location.hash.split('?')[0]);
    button.title = t('多人协作', 'Collaborate', 'Collabora');
    if (guest || wasActive) {
      guest = false;
      editor.restore();
    }
    editor.toolbar();
  }
  function show() {
    if (!active) return;
    dismiss();
    const panel = dialog = document.createElement('dialog');
    const room=active;
    panel.className = 'collab-panel';
    panel.dataset.i18nSkip = '';
    const title = document.createElement('h3');
    title.id = 'room-heading';
    panel.setAttribute('aria-labelledby', title.id);
    title.textContent = t('邀请协作', 'Invite editors', 'Invita a collaborare');
    const note = document.createElement('p');
    note.textContent = t(
      '持链接者均可编辑。房主离开后自动交接，所有人离开后房间关闭。',
      'Anyone with the link can edit. Hosting transfers automatically until everyone leaves.',
      'Chi ha il link può modificare. Il ruolo di host passa automaticamente finché rimane qualcuno.',
    );
    const input = document.createElement('input');
    input.setAttribute('aria-label', WS.t('Collaboration link', 'Link di collaborazione', '协作链接'));
    input.readOnly = true;
    input.value = room.link;
    input.onclick = () => input.select();
    const actions = document.createElement('div');
    function action(label:string, fn:()=>void) {
      const b = document.createElement('button');
      b.className = 'btn btn--sm';
      b.textContent = label;
      b.onclick = async ()=>{
        if(b.ariaBusy==='true')return
        b.ariaBusy='true'
        try{await fn()}finally{b.removeAttribute('aria-busy')}
      };
      actions.append(b);
      return b;
    }
    const copy = action(t('复制链接', 'Copy link', 'Copia link'), async () => {
      input.select();
      try {
        await navigator.clipboard.writeText(input.value);
      } catch {
        let ok=false
        try{ok=document.execCommand('copy')}catch{/* Clipboard access denied. */}
        if(!ok){input.select();DDB.ui.toast(t('复制失败，请手动复制','Copy failed. Copy manually.','Copia non riuscita. Copia manualmente.'));return}
      }
      copy.dispatchEvent(new Event('nk:copied',{bubbles:true}))
    });
    action(t('离开协作', 'Leave room', 'Esci'), () => {
      previous = invite;
      stop();
    });
    const saveLabel=t('全员保存', 'Save for everyone', 'Salva per tutti');
    const saveRoom = action(saveLabel, async () => {
      saveRoom.disabled = true;
      saveRoom.setAttribute('aria-busy','true');
      saveRoom.textContent=t('正在保存…','Saving…','Salvataggio…');
      try{
        const result = await DDB.room.saveTogether();
        const retry=t('重试保存','Retry save','Riprova il salvataggio');
        saveRoom.textContent=result
          ? (result.saved===result.total?'✓ '+saveLabel:retry)+' · '+result.saved+'/'+result.total
          : retry;
      }finally{
        saveRoom.disabled = false;
        saveRoom.removeAttribute('aria-busy');
      }
    });
    saveRoom.dataset.roomSave = '';
    saveRoom.setAttribute('aria-live','polite');
    const roster = document.createElement('section'),
      diagnostic = document.createElement('section');
    diagnostic.className='nk-room-health'
    function statusRow(label:string){
      const row=document.createElement('div'),key=document.createElement('span'),value=document.createElement('strong')
      key.textContent=label
      row.append(key,value);diagnostic.append(row)
      return value
    }
    const connection=statusRow(t('连接','Connection','Connessione'))
    const storageState=statusRow(t('本地保存','Local save','Salvataggio locale'))
    const alerts=statusRow(t('提示','Notice','Avvisi'))
    function updateRow(el:HTMLElement,value:string,alert=false){
      if(el.textContent!==value)el.textContent=value
      if(el.parentElement!.hidden!==!value)el.parentElement!.hidden=!value
      el.toggleAttribute('data-warning',alert)
    }
    const rows=new Map<string,HTMLElement>();
    function list() {
      if (active!==room || !roster.isConnected) return;
      const storage = room.storage;
      const failure=storage.reason==='QuotaExceededError'
        ?t('本地空间不足，请导出副本','Storage full. Export a copy.','Spazio esaurito. Esporta una copia.')
        :storage.reason==='SecurityError'||storage.reason==='NotAllowedError'
        ?t('请允许网站存储并导出副本','Allow site storage and export a copy.','Consenti i dati del sito ed esporta una copia.')
        :t('本地保存失败，正在重试。请导出副本。','Local save failed. Retrying. Export a copy.','Salvataggio locale fallito. Nuovo tentativo in corso. Esporta una copia.')
      const saved = storage.failed ? failure
        : storage.pending || !storage.savedAt ? t('等待保存', 'Saving…', 'Salvataggio…')
        : t('本机已保存', 'Saved locally', 'Salvato in locale') + ' ' + new Date(storage.savedAt).toLocaleTimeString();
      const members=room.roster();
      const high=members.filter(m=>Number.isFinite(m.ms)&&(m.ms??0)>300).length;
      const lag=high?t('高延迟成员','High latency','Latenza elevata')+' (>300 ms) · '+high:'';
      const ack=room.acknowledgements;
      const waiting=ack && t('等待成员确认','Waiting for acknowledgements','In attesa di conferma')+' '+ack.saved+'/'+ack.total;
      if(waiting&&saveRoom.disabled)saveRoom.textContent=waiting;
      updateRow(connection,button.title)
      updateRow(storageState,saved,storage.failed)
      updateRow(alerts,[waiting,lag,button.dataset.vault].filter(Boolean).join(' · '),!!button.dataset.vault && button.dataset.vault!=='Backup ✓')
      if(roster.parentElement?.hidden)return
      const activeIds=new Set(members.map(m=>m.id));
      const motion=window.nkMotion?.enabled('collaboration')?window.nkMotion:undefined;
      const layout=motion&&[...rows.keys()].some(id=>!activeIds.has(id));
      const from=new Map<HTMLElement,number>();
      if(layout)for(const el of rows.values())from.set(el,el.offsetTop);
      for(const [id,row] of rows){
        if(activeIds.has(id))continue;
        motion?.exit(row);
        row.remove();
        rows.delete(id);
      }
      for (const member of members) {
        const row=rows.get(member.id)||document.createElement('article');
        const b = row.querySelector('button')||document.createElement('button');
        b.className = 'btn btn--sm';
        const text =
          (member.leader ? '★ ' : '') +
          member.name +
          ' · ' +
          ({ er: 'designER', noer: 'noER', ra: 'designQT', translater: 'translatER' }[member.tool] ||
            WS.t('Away', 'Assente', '离开编辑器')) +
          ' · ' +
          (member.turn ? 'TURN' : member.direct ? 'RTC' : 'Relay') +
          ' · ' +
          (member.ms ?? '…') +
          ' ms · ' +
          WS.t('Follow', 'Segui', '跟随');
        const title=text+(member.admin?' · Admin':'');
        const avatar = b.querySelector('span')||document.createElement('span');
        if(b.title!==title){
          b.title=title;
          avatar.className = 'peer-avatar';
          avatar.textContent = Array.from(member.name)[0]?.toUpperCase() || '•';
          avatar.style.background = peerColor(member.id);
          b.replaceChildren(avatar,title);
        }
        b.onclick = () => {
          const dest = member.tool || 'er';
          if (document.body.dataset.route !== dest) location.hash = '#/tools/' + dest;
          if (dest === 'er') editor.follow(member.id);
          else DDB.room.follow(member.id);
          panel.close();
        };
        const roleKey=[room.host,room.admin,member.leader,member.admin,member.tool].join('|');
        if(row.dataset.roles===roleKey)continue;
        const isNew=!rows.has(member.id);
        row.dataset.roles=roleKey;
        row.replaceChildren(b);
        if (room.host || (room.admin && !member.leader && !member.admin)) {
          const hand = document.createElement('button'),
            remove = document.createElement('button');
          hand.textContent = WS.t('Make host', 'Rendi host', '转让房主');
          hand.title = WS.t('Transfer hosting', 'Trasferisci ruolo', '转让房主');
          hand.onclick = () => {
            room.transfer(member.id);
            panel.close();
          };
          remove.textContent = WS.t('Disconnect', 'Disconnetti', '断开');
          remove.title = WS.t('Disconnect', 'Disconnetti', '断开连接');
          remove.onclick = async () => {
            if (
              await confirmAction(
                WS.t,
                WS.t(
                  'Disconnect this session? Start a new room to invalidate access to future edits.',
                  'Disconnettere? Crea una nuova stanza per escludere accessi futuri.',
                  '断开此会话？如需阻止旧链接查看后续更改，请更换房间。',
                ),
              )
            )
              room.remove(member.id);
          };
          const role=document.createElement('button');
          role.dataset.role=member.admin?'edit':'admin';
          role.textContent=member.admin ? WS.t('Make editor','Rendi editor','改为编辑者') : WS.t('Make admin','Rendi admin','设为管理员');
          role.title=WS.t('Admins may disconnect editors until host transfer','Gli admin possono disconnettere editor fino al cambio host','管理员可以断开编辑者，换房主时重置');
          role.onclick=()=>{room.grant(member.id,!member.admin);list();};
          for (const el of room.host ? [role, hand, remove] : [remove]) {
            el.className = 'btn btn--sm';
            row.append(el);
          }
        }
        if(isNew){
          rows.set(member.id,row);
          roster.append(row);
        }
        motion?.enter(isNew?row:avatar,'member');
      }
      if(layout)for(const el of rows.values()){
        const before=from.get(el);
        if(before!==undefined&&before!==el.offsetTop)motion.move(el,0,before-el.offsetTop);
      }
    }
    action(WS.t('Read-only link', 'Link sola lettura', '只读链接'), async () => {
      try {
        input.value = await room.shareView();
        input.select();
        note.textContent = WS.t(
          'Read only · while this page stays open',
          'Sola lettura · mantieni aperta questa pagina',
          '只读观看 · 请保持本页在线',
        );
      } catch (e) {
        void noticeDialog(WS.t, e instanceof Error?e.message:String(e));
      }
    });
    action(
      WS.t('Preview all four tools', 'Anteprima di tutti gli strumenti', '只读预览四个工具'),
      async () => {
        try {
          input.value = await room.shareView(true);
          input.select();
          note.textContent = WS.t(
            'Read only · all tools',
            'Sola lettura · tutti gli strumenti',
            '只读 · 全部工具',
          );
        } catch {
          note.textContent = WS.t('Relay unavailable', 'Relay non disponibile', '中继不可用');
        }
      },
    );
    action(WS.t('Revoke viewers', 'Revoca spettatori', '撤销只读链接'), () => {
      room.revoke();
      input.value = room.link;
      note.textContent = WS.t('Editors only', 'Solo editor', '编辑链接');
    });
    action('QR', async () => {
      const src = await (await WS.extras()).QRCode.toDataURL(input.value, { width: 200 });
      const img = new Image();
      img.src = src;
      panel.querySelector('img')?.remove();
      panel.append(img);
    });
    action(WS.t('Private server', 'Server privato', '私人服务器'), async () => {
      const token = await WS.ask(
        WS.t(
          'Backup future rooms to this private server. Enter token or clear to disable.',
          'Backup delle prossime stanze. Token o vuoto per disattivare.',
          '将以后加入的房间备份到本站私人服务器。输入令牌，留空关闭。',
        ),'',true,
      );
      if (token === null) return;
      if (token) sessionStorage.setItem('ddb:vault', token);
      else sessionStorage.removeItem('ddb:vault');
    });
    if (room.host)
      action(WS.t('Rotate invitation', 'Nuovo invito', '更换邀请链接'), async () => {
        if (
          !room.host ||
          !(await confirmAction(
            WS.t,
            WS.t(
              'Start a separate room with this model? Send the new link to trusted editors. Previous participants retain their old copy.',
              'Creare una nuova stanza? Condividi il nuovo link. La copia precedente rimane ai partecipanti.',
              '用当前模型创建新房间？请把新链接发给可信编辑者，旧房间只保留原副本。',
            ),
          ))
        )
          return;
        panel.remove();
        room.stop();
        active = null;
        previous = null;
        start();
      });
    const hide = action('', () => {
      document.documentElement.classList.toggle('hide-peers');
      sessionStorage.setItem(
        'ddb-hide-peers',
        document.documentElement.classList.contains('hide-peers') ? '1' : '0',
      );
      if(document.documentElement.classList.contains('hide-peers'))DDB.room.clearCursors();
      label();
    });
    function label() {
      hide.textContent = document.documentElement.classList.contains('hide-peers')
        ? WS.t('Show cursors', 'Mostra cursori', '显示协作光标')
        : WS.t('Hide cursors', 'Nascondi cursori', '隐藏协作光标');
    }
    label();
    const more = document.createElement('details'),
      summary = document.createElement('summary');
    summary.textContent = WS.t(
      'Previews, QR and backups',
      'Anteprime, QR e backup',
      '只读预览、二维码与备份',
    );
    const extra = document.createElement('div');
    extra.className='nk-room-extras'
    for (const node of Array.from(actions.children).slice(3)) extra.append(node);
    more.append(summary, extra);
    const members = document.createElement('h4');
    members.textContent = WS.t('Participants', 'Partecipanti', '在线成员');
    const shared = document.createElement('p');
    shared.textContent = t('我','You','Tu')+' · '+WS.json('nickname','')+' · designER · translatER · noER · designQT';
    shared.className = 'room-targets';
    const privacy = document.createElement('p');
    privacy.textContent = WS.t(
      'Other workspace pages stay local. Choose designER only or all four tools. Keep this page open.',
      'Le altre pagine restano locali. Scegli designER o tutti gli strumenti. Mantieni aperta questa pagina.',
      '其他页面保留在本地。可选择仅预览 designER 或全部四个工具。分享时请保持本页在线。',
    );
    more.append(privacy);
    const section = (key:string,label:string) => {
      const box = document.createElement('details'), head = document.createElement('summary');
      box.dataset.log=key;
      head.textContent=label;
      box.append(head,document.createElement('div'));
      box.ontoggle=()=>{if(box.open && active) logs();};
      return box;
    };
    const versions=section('versions',t('共享版本 · 四个工具','Shared versions · Four tools','Versioni condivise · Quattro strumenti'));
    const timeline=section('activity',t('本次会话动态','Session activity','Attività della sessione'));
    const filters=document.createElement('section');
    filters.className='ws-row';
    const category=document.createElement('select');
    category.setAttribute('aria-label',t('动态类型','Activity type','Tipo di attività'));
    for(const [key,text] of [['',t('全部动态','All activity','Tutte le attività')],['edit',t('编辑','Edits','Modifiche')],['member',t('成员','Members','Partecipanti')],['save',t('版本','Versions','Versioni')]]){
      category.add(new Option(text,key));
    }
    const search=document.createElement('input');
    search.type='search';
    search.placeholder=t('作者、工具或对象','Author, tool or object','Autore, strumento o oggetto');
    search.setAttribute('aria-label',search.placeholder);
    filters.append(category,search);
    timeline.insertBefore(filters,timeline.lastChild);
    category.onchange=search.oninput=()=>{if(active)logs()};
    function activity(){
      const query=search.value.toLowerCase().trim();
      const entries:Entry[]=[];
      if(!category.value||category.value==='edit')entries.push(...room.events());
      if(!category.value||category.value==='member')entries.push(...presence);
      if(!category.value||category.value==='save')for(const v of room.versions()){
        entries.push({at:v.at,author:v.author,what:v.label==='↶'?t('恢复前的版本','Before restore','Prima del ripristino'):
          t('共享版本','Shared version','Versione condivisa')+' · '+v.label});
      }
      return entries.filter(e=>!query||[e.author,e.what].some(s=>s?.toLowerCase().includes(query)))
        .sort((a,b)=>b.at-a.at).slice(0,100);
    }
    const rendered=new WeakMap<Element,string>()
    let restoringVersion=false;
    function logs(){
      if(active!==room||!panel.isConnected)return
      for(const box of [versions,timeline]){
        if(!box.open||box.parentElement?.hidden) continue;
        const body=box.lastElementChild!, history=box===versions;
        const rows=history ? room.versions() : activity();
        const key=JSON.stringify([room.host,history&&restoringVersion,rows]);
        if(rendered.get(body)===key) continue;
        rendered.set(body,key);
        const first=body.firstElementChild?.firstChild?.textContent
        body.textContent=rows.length ? '' : history ? t('全员保存后在这里查看版本','Save for everyone to create a version','Salva per tutti per creare una versione') : t('暂无匹配的动态','No matching activity','Nessuna attività corrispondente');
        for(const entry of rows){
          const row=document.createElement('div');
          row.textContent=[new Date(entry.at).toLocaleString(),entry.author,'what' in entry?entry.what:(entry.label==='↶' ? t('↶ 恢复前','↶ Before restore','↶ Prima del ripristino') : entry.label)].filter(Boolean).join(' · ');
          body.append(row);
          if(body.firstElementChild===row&&first!==row.textContent&&window.nkMotion?.enabled('collaboration'))
            window.nkMotion.enter(row,'member')
          if(!history||!('id' in entry)) continue;
          function control(key:string,label:string,fn:()=>void){
            const b=document.createElement('button');
            b.className='btn btn--sm';
            b.dataset.versionAction=key;
            if(key==='restore')b.disabled=restoringVersion;
            b.textContent=label;
            b.onclick=async()=>{
              b.disabled=true;
              try {await fn();}
              catch { void noticeDialog(WS.t, t('操作失败，请检查版本和房主状态','Check the version and host status','Controlla versione e ruolo host')); }
              finally {b.disabled=false;}
            };
            row.append(' ',b);
          }
          control('compare',t('图形对比','Compare ER','Confronta ER'),()=>WS.compareER(room.versionData(entry.id).er,room.currentER(),entry.author));
          if(room.host) control('restore',t('恢复','Restore','Ripristina'),async()=>{
            if(restoringVersion)return;
            if(!(await confirmAction(WS.t, t('为所有人恢复四个工具？将保留恢复点。','Restore all four tools for everyone? A recovery point will be kept.','Ripristinare i quattro strumenti per tutti? Verrà salvato un punto di recupero.'))))return;
            restoringVersion=true;
            for(const button of versions.querySelectorAll<HTMLButtonElement>('[data-version-action=restore]'))button.disabled=true;
            try {
              if(!await room.restoreVersion(entry.id)||room!==active)throw Error();
              await DDB.room.saveTogether(t('恢复','Restore','Ripristino'),true);
            } finally {
              restoringVersion=false;
              if(active===room&&panel?.isConnected){rendered.delete(versions.lastElementChild!);logs()}
            }
          });
        }
      }
    }
    const tabs=document.createElement('nav'),pages=document.createElement('div'),footer=document.createElement('footer')
    panel.classList.add('nk-room-pages')
    actions.className='nk-room-leave'
    roster.className='nk-room-people'
    const groups=[[note,input,actions,members,roster],[versions],[diagnostic,timeline,more]]
    const labels=[WS.t('Share & members','Condividi e membri','分享与成员'),WS.t('Versions','Versioni','共享版本'),WS.t('Status','Stato','状态诊断')]
    const select=(index:number)=>{
      Array.from(pages.children).forEach((el,i)=>{
        ;(el as HTMLElement).hidden=i!==index
        tabs.children[i].setAttribute('aria-pressed',String(i===index))
      })
      tabs.style.setProperty('--tab',String(index))
      pages.scrollTop=0
      if(index===1)versions.open=true
      if(panel.open)list()
      if(index>0)logs()
    }
    groups.forEach((items,i)=>{
      const section=document.createElement('div'),button=document.createElement('button')
      if(i>0)section.className='nk-room-detail'
      section.append(...items);pages.append(section)
      button.type='button';button.textContent=labels[i];button.onclick=()=>select(i)
      tabs.append(button)
    })
    panel.append(title,shared,tabs,pages,footer)
    select(0)

    const close = action(t('关闭', 'Close', 'Chiudi'), () => panel.close());
    copy.classList.add('btn--primary')
    input.addEventListener('focus',()=>input.select())
    footer.append(copy,saveRoom,close);
    document.body.append(panel);
    panel.showModal();
    room.ping();
    list();
    let frame=0
    const refresh=()=>{
      if(frame||document.hidden||!panel.open)return
      frame=requestAnimationFrame(()=>{
        frame=0
        if(panel.open&&active===room){list();logs()}
      })
    }
    document.addEventListener('visibilitychange',refresh)
    refreshPanel=refresh
    closePanel=()=>{
      refreshPanel=undefined
      document.removeEventListener('visibilitychange',refresh)
      cancelAnimationFrame(frame)
      for(const row of rows.values())window.nkMotion?.cancel(row);
      rows.clear();
    };
    panel.addEventListener('close',()=>{if(dialog===panel)dismiss()},{once:true});
    input.select();
  }
  async function start(id?:string) {
    presence.length=0;
    if (!crypto.subtle) {
      stop();
      void noticeDialog(
        WS.t,
        t(
          '协作需要 HTTPS 或 localhost',
          'Use HTTPS or localhost to collaborate',
          'Usa HTTPS o localhost per collaborare',
        ),
      );
      return;
    }
    let previousCount:number|null = null,
      previousConnection:boolean|undefined, previousStatus:string|undefined;
    const token = ++generation;
    joining = true;
    holdMotion(true);
    button.textContent = 'P2P …';
    const fail = () => {
      if (token !== generation) return;
      stop();
      void noticeDialog(
        WS.t,
        t(
          '无法连接协作项目，请检查网络或邀请链接。',
          'Cannot join. Check your network and invitation.',
          'Connessione non riuscita. Verifica rete e invito.',
        ),
      );
    };
    timeout = setTimeout(fail, 25000);
    try {
      if(!depsSettled || typeof window.startCollab!=='function'){
        await dependencies();
        if (token !== generation) return;
      }
      const session = await window.startCollab(
        {
          ...editor,
          cursor(id, p) {
            if(token!==generation)return;
            DDB.room.pointer(id, p);
            if(p?.tool==='er'&&document.body.dataset.route==='er'&&!document.documentElement.classList.contains('hide-peers')){
              erCursors.add(id);
              editor.cursor(id,p);
            }else if(erCursors.delete(id))editor.cursor(id,null);
          },
          yieldDrag(id) {
            if(token!==generation)return;
            editor.yieldDrag(id);
            if(!Array.isArray(id))DDB.room.yieldDrag(id);
          },
          historyFull() { DDB.ui.toast(WS.t('Project too large for shared history. Saving locally.', 'Progetto troppo grande per la cronologia condivisa. Salvataggio locale.', '项目超出共享历史上限，仍保存本机快照。'),'warn'); },
          checkpointChanged(){if(token===generation)refreshPanel?.()},
          networkError() {
            if(token!==generation)return;
            refreshPanel?.()
            button.dataset.vault = WS.t(
              'Check sync or storage',
              'Controlla rete o archivio',
              '请检查同步或存储',
            );
          },

          tile(model){if(token===generation)closeOverview?.update(model)},
          overview(model,request) {
            if(token!==generation || !id || closeOverview)return
            closeOverview=roomOverview(model, WS.t,request,!!editor.insertQueued,message=>{if(token===generation)DDB.ui.toast(message)})
          },
          initial: DDB.room.initial,
          receive: (...args)=>{if(token===generation)return DDB.room.receive(...args)},
          set(m, first) {
            if(token!==generation)return;
            // Older cached transports filter foreign keys against top-level
            // attributes only. Read their unfiltered CRDT snapshot before
            // normalizing in the editor, which validates nested references.
            if(active && !active.sourceReader && editor.normalizesInput &&
               Array.isArray(m.entities) && m.entities.some(e=>
                 e.attributes?.some((a:{children?:unknown[]})=>a.children?.length))){
              const raw=active.currentER()
              if(Array.isArray(raw.entities)){
                const original=new Map(raw.entities.map(e=>[e.id,e.fks]))
                m={...m,entities:m.entities.map(e=>{
                  const fks=original.get(e.id)
                  return Array.isArray(fks)&&fks.length>(e.fks?.length??0)?{...e,fks}:e
                })}
              }
            }
            editor.set(m, first);
            // Yjs produces a detached tree for each paint. The normalizer
            // creates a separate editor model so no future edits touch it.
            DDB.room.source(m,editor.normalizesInput ? ()=>structuredClone(m) : undefined);
          },
          fail,
          removed() {
            if (token === generation) {
              stop();
              void noticeDialog(WS.t, WS.t('Disconnected by host', 'Disconnesso dal proprietario', '房主已断开此会话'));
            }
          },
          vault(ok) {
            refreshPanel?.()
            if(token!==generation)return;
            button.dataset.vault = ok ? 'Backup ✓' : 'Backup ×';
          },
          async persistSharedSave(name) {
            if(token!==generation||!active)return false;
            // Guests only persist the encrypted room. Never write into a
            // guest's personal project or trigger its cloud upload.
            return guest || await DDB.room.localVersion(active,WS.t('Shared save','Salva per tutti','全员保存')+' · '+name);
          },
          saved(name, ok) {
            refreshPanel?.()
            if (token !== generation) return;
            DDB.ui.toast(name + ' · ' + (ok
              ? t('全员保存 · 本机已保存', 'Shared save · Saved locally', 'Salva per tutti · Salvato in locale')
              : t('本机保存未确认，请重试', 'Local save unconfirmed. Retry.', 'Salvataggio locale non confermato. Riprova.')),
              ok ? 'ok' : 'err', 5000);
          },
          status(ready, count, direct, relay, isHost, turns, syncing) {
            refreshPanel?.()
            if (token !== generation) return;
            if (ready) {
              const queued=closeOverview?.take()
              closeOverview?.();closeOverview=undefined;
              if(queued?.length){
                // status() can run inside render() and before begin(). Only
                // submit normal editor commands after both have completed.
                const drain=()=>{
                  if(token!==generation)return
                  if(!active||active.viewsPending||editor.busy()){
                    drainTimer=window.setTimeout(drain,80)
                    return
                  }
                  for(const point of queued){
                    if(token!==generation)return
                    if('id' in point){
                      if(!editor.renameQueued?.(point.id,point.before,point.after)){
                        DDB.ui.toast(WS.t('Rename skipped. Check the current entity.','Rinomina non applicata. Controlla l’entità attuale.','未应用改名，请核对当前实体。'),'warn')
                      }
                    }else editor.insertQueued?.(point)
                  }
                }
                drainTimer=window.setTimeout(drain,0)
              }
              clearTimeout(timeout);
              if (sharedReturn && id === sharedReturn[2] && !returned) {
                returned = true;
                setTimeout(() => {
                  if (token === generation) location.hash = '#/tools/' + sharedReturn[1];
                }, 0);
              }
            }
            // Presence and edit packets often carry identical visible
            // status. Avoid rewriting the toolbar for every member.
            const signature = [ready,count,direct,relay,isHost,turns,syncing,navigator.onLine,
              document.documentElement.lang].join('|');
            if (previousStatus === signature) return;
            previousStatus = signature;
            if(button.dataset.host!==String(isHost))button.dataset.host = String(isHost);
            const text = !ready ? 'P2P …' : (isHost ? '★ ' : '● ') + 'P2P · ' + (count + 1);
            if (button.textContent !== text) button.textContent = text;
            const state = !navigator.onLine
              ? t('离线', 'Offline', 'Offline')
              : !ready
                ? t('连接中', 'Connecting', 'Connessione')
                : !direct && !relay
                  ? t('重连中', 'Reconnecting', 'Riconnessione')
                  : syncing
                    ? t('同步中', 'Syncing', 'Sincronizzazione')
                    : !count
                      ? t('等待成员', 'Waiting for peers', 'In attesa')
                      : t('已同步', 'Synced', 'Sincronizzato');
            if (ready && previousCount !== null && previousCount !== count) {
              const joined = count > previousCount;
              recordPresence((joined ? t('成员加入','Member joined','Partecipante entrato') : t('成员离开','Member left','Partecipante uscito'))+' · '+(count+1));
              // Keep the roster and event log immediate. A wave of joins
              // should animate one notice per client, not one per member.
              if(!presenceTimer){
                const from=previousCount
                presenceTimer=window.setTimeout(()=>{
                  presenceTimer=0
                  if(token!==generation||previousCount===null||from===previousCount)return
                  DDB.ui.toast((previousCount>from
                    ? t('成员加入','Member joined','Partecipante entrato')
                    : t('成员离开','Member left','Partecipante uscito'))+' · '+(previousCount+1))
                },240)
              }
            }
            if (ready) previousCount = count;
            const connected = !!(direct || relay);
            if (ready && previousConnection === false && connected)
              DDB.ui.toast(t('连接已恢复', 'Reconnected', 'Riconnesso'));
            if (ready) previousConnection = connected;
            if(button.dataset.sync!==state)button.dataset.sync = state;
            if(button.dataset.i18nSkip!=='')button.dataset.i18nSkip = '';
            const title =
              state +
              ' · ' +
              (turns ? 'TURN × ' + turns + ' · ' : '') +
              (isHost ? t('房主', 'Host', 'Host') : t('编辑者', 'Editor', 'Editor')) +
              ' · WebRTC × ' +
              (direct - turns) +
              (relay ? ' · ' + t('加密中继', 'Encrypted relay', 'Relay cifrato') : '');
            if(button.title!==title)button.title=title;
            if(ready || active)editor.toolbar();
          },
        },
        id,
      );
      if (token !== generation) return session.stop();
      active = session;
      DDB.room.begin(session, guest, session.sourceReader?.() || (()=>editor.get()),clearER);
      session.initTools();
      DDB.room.ready();
      window.dispatchEvent(new Event('nkdb:room'));
      joining = false;
      editor.toolbar();
      if (!id) {
        invite = session.link.split('?join=')[1];
        const currentTool = ['ra', 'noer', 'translater'].includes(document.body.dataset.route||'')
          ? document.body.dataset.route
          : 'er';
        window.history.replaceState(null, '', '#/tools/' + currentTool + '?join=' + invite);
        try {
          sessionStorage.setItem('ddb-owner-' + invite.split('.')[0], '1');
        } catch {}
        show();
      }
    } catch (e) {
      console.warn('Room connection failed');
      fail();
    }
  }
  async function toggle() {
    if (active) return show();
    if (joining) return stop();
    if (previous) {
      const room = previous;
      previous = null;
      if (
        await confirmAction(
          WS.t,
          t(
            '重新加入上次协作并同步最新改动？',
            'Rejoin the last room and sync changes?',
            'Rientrare nella stanza e sincronizzare le modifiche?',
          ),
        )
      ) {
        const original = location.hash;
        window.history.replaceState(null, '', '#/tools/er?join=' + room);
        join(true);
        if (/^#\/tools\/(ra|noer|translater)$/.test(original))
          window.history.replaceState(null, '', original + '?join=' + room);
        return;
      }
    }
    const question = t(
      '创建房间后，持链接者可编辑四个工具。使用 WebRTC 和加密公共中继。请输入显示名称，留空使用默认名称。',
      'Anyone with the link can edit all four tools via WebRTC and an encrypted public relay. Enter your display name or leave blank for the default.',
      'Chi ha il link può modificare i quattro strumenti tramite WebRTC e relay pubblico cifrato. Inserisci il nome visibile o lascia vuoto per il nome predefinito.'
    );
    const promptGeneration=generation
    const value = WS.json('nickname', '');
    const name = await DDB.ui.prompt({ title:t('创建房间','Create room','Crea stanza'),
      label:t('显示名称','Display name','Nome visibile'), hint:question, value:value || 'Host' });
    if (name == null || active || joining || generation!==promptGeneration) return;
    try { WS.set('nickname', name.trim().slice(0, 28)); } catch {}
    start();
  }
  async function join(resume?:boolean) {
    const next = invitation();
    if (!next || ((active || joining) && next === invite)) return;
    if (active || joining) stop();
    invite = next;
    guest = true;
    suffix = guestId();
    holdMotion(true);
    editor.lock();
    let owner = false;
    try {
      owner = sessionStorage.getItem('ddb-owner-' + next.split('.')[0]) === '1';
    } catch {}
    if (resume !== true && !owner) {
      // Desktop prompts are asynchronous. A route change or stop must
      // invalidate them before they can open a stale session.
      const promptGeneration=++generation
      joining=true
      void dependencies().catch(()=>{})
      const question = t(
        '加入四个共享编辑器？仅打开可信链接。输入显示名称，留空使用默认名称。',
        'Join all four shared editors? Only open trusted links. Enter a display name or leave blank for the default.',
        'Entrare nei quattro editor condivisi? Apri solo link fidati. Nome visibile (facoltativo):'
      );
      const defaultName = WS.json('nickname', '');
      const nickname = await DDB.ui.prompt({ title: t('加入协作', 'Join room', 'Entra nella stanza'),
        label: t('显示名称', 'Display name', 'Nome visibile'), hint: question,
        value: defaultName || 'Guest-' + suffix.slice(1) });
      if (next !== invite || generation!==promptGeneration) {
        if(!active && !joining)holdMotion(false);
        return;
      }
      if (nickname === null) return stop();
      try { WS.set('nickname', nickname.trim().slice(0, 28)); } catch {}
    }
    start(invite);
  }
  return {
    toggle,
    join,
    stop,
    get active() {
      return !!active;
    },
    importTarget(){
      const room=active, epoch=generation;
      if(!joining)room?.update();
      const revision=room?.erRevision;
      return {
        shared:!!room,
        current:()=>!joining && epoch===generation && room===active,
        async apply(model:Record<string,unknown>){
          if(!room || joining || room!==active || epoch!==generation || revision===undefined)
            throw Error('Room changed');
          return room.replaceER(model,revision,t('导入 ER 前','Before ER import','Prima dell’importazione ER'));
        }
      };
    },
    lease: (id:string|string[]) => active?.lease(id) ?? true,
    cursor: (p:Omit<Cursor,'name'>) => active?.cursor(p),
    get suffix() {
      return guest ? suffix : '';
    },
    get guest() {
      return guest;
    },
    get undo() {
      return active?.undo;
    },
    update(typing?:boolean) {
      if(active && active.update(typing)!==false) DDB.room.source(editor.peek?.() ?? editor.get(), active.sourceReader?.());
    },
  };
};

Object.assign(DDB,{liveShare})
