window.DDB.liveShare = function (button, editor) {
  const invitation = () => location.hash.match(/^#\/tools\/er\?join=([a-f0-9]{32}\.[a-f0-9]{32})$/)?.[1];
  let invite = invitation();
  let suffix = guestId();
  function guestId() {
    return invite ? '_' + crypto.getRandomValues(new Uint16Array(1))[0].toString(36) : '';
  }
  const t = (zh, en, it) => ({ zh, it })[document.documentElement.lang.slice(0, 2)] || en;
  let active, generation = 0, joining = false, guest = !!invite, timeout, panel;
  const scripts = window.DDB.collabScripts ||= {};
  function load(name) {
    return scripts[name] ||= new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.onload = resolve;
      script.onerror = () => { delete scripts[name]; reject(Error(name)); };
      script.src = 'assets/js/' + name + '.js';
      document.head.appendChild(script);
    });
  }
  function stop() {
    generation++;
    joining = false;
    clearTimeout(timeout);
    panel?.remove();
    active?.stop();
    active = null;
    button.textContent = 'P2P';
    button.title = t('多人协作','Collaborate','Collabora');
    if (guest) {
      guest = false;
      if (location.hash === '#/tools/er?join=' + invite) window.history.replaceState(null, '', '#/tools/er');
      editor.restore();
    }
    editor.toolbar();
  }
  function show() {
    if (!active) return;
    if (!active.link) {
      if (confirm(t('离开协作并恢复个人草稿？','Leave and restore your draft?', 'Uscire e ripristinare la bozza?'))) stop();
      return;
    }
    panel?.remove();
    panel = document.createElement('dialog');
    panel.className = 'collab-panel';
    const title = document.createElement('h3');
    title.textContent = t('邀请协作','Invite editors','Invita a collaborare');
    const note = document.createElement('p');
    note.textContent = t('持链接者均可编辑。请保持此页面开启。','Anyone with this link can edit. Keep this page open.', 'Chiunque abbia il link può modificare. Tieni aperta questa pagina.');
    const input = document.createElement('input');
    input.readOnly = true;
    input.value = active.link;
    input.onclick = () => input.select();
    const actions = document.createElement('div');
    function action(label, fn) {
      const b = document.createElement('button');
      b.className = 'btn btn--sm';
      b.textContent = label;
      b.onclick = fn;
      actions.append(b);
      return b;
    }
    const copy = action(t('复制链接','Copy link','Copia link'), async () => {
      input.select();
      try {
        await navigator.clipboard.writeText(input.value);
        copy.textContent = t('已复制','Copied','Copiato');
      } catch { document.execCommand('copy'); }
    });
    action(t('停止分享','Stop sharing','Termina'), stop);
    action(t('关闭','Close','Chiudi'), () => panel.close());
    panel.append(title, note, input, actions);
    document.body.append(panel);
    panel.showModal();
    input.select();
  }
  async function start(id) {
    if (!crypto.subtle) {
      stop();
      return alert(t('协作需要 HTTPS 或 localhost','Use HTTPS or localhost to collaborate','Usa HTTPS o localhost per collaborare'));
    }
    const token = ++generation;
    joining = true;
    button.textContent = 'P2P …';
    const fail = () => {
      if (token !== generation) return;
      stop();
      alert(t('无法连接协作项目，请检查网络或邀请链接。','Cannot join. Check your network and invitation.', 'Connessione non riuscita. Verifica rete e invito.'));
    };
    timeout = setTimeout(fail, 25000);
    try {
      await Promise.all([load('peerjs.min').catch(() => {}), load('sync.min')]);
      if (token !== generation) return;
      const session = await window.startCollab({
        ...editor, fail,
        ended() {
          if (token !== generation) return;
          alert(t('分享已结束','Sharing ended','Condivisione terminata'));
          stop();
        },
        status(ready, count, direct, relay) {
          if (token !== generation) return;
          if (ready) clearTimeout(timeout);
          const text = !ready ? 'P2P …' : id && !count ? 'P2P ↻' : '● P2P · ' + (count + 1);
          if (button.textContent !== text) button.textContent = text;
          button.title = 'WebRTC × ' + direct + (relay ? ' · ' + t('加密中继','Encrypted relay','Relay cifrato') : '');
          editor.toolbar();
        }
      }, id);
      if (token !== generation) return session.stop();
      active = session;
      joining = false;
      editor.toolbar();
      if (!id) show();
    } catch (e) { console.warn(e); fail(); }
  }
  function toggle() {
    if (active) return show();
    if (joining) return stop();
    if (confirm(t('允许持链接者编辑当前 ER 图？使用 WebRTC 和加密公共中继。','Allow anyone with the link to edit this ER diagram via WebRTC and an encrypted public relay?', 'Consentire a chi ha il link di modificare il diagramma tramite WebRTC e relay pubblico cifrato?'))) start();
  }
  function join() {
    const next = invitation();
    if (!next || ((active || joining) && next === invite)) return;
    if (active || joining) stop();
    invite = next;
    guest = true;
    suffix = guestId();
    editor.lock();
    if (confirm(t('加入多人编辑？仅打开可信链接。你的个人草稿会保留。','Join this shared editor? Only open trusted links. Your local draft is preserved.', 'Partecipare alla modifica? Apri solo link fidati. La tua bozza sarà conservata.'))) start(invite);
    else stop();
  }
  return {toggle, join, stop, get suffix() { return guest ? suffix : ""; }, get guest() { return guest; }, get undo() { return active?.undo; }, update(typing) { active?.update(typing); }};
};
