window.DDB.liveShare = function (button, editor) {
  const invitation = () => location.hash.match(/^#\/tools\/er\?join=([a-f0-9]{32}\.[a-f0-9]{32})$/)?.[1];
  let invite = invitation(),
    previous = null;
  let suffix = guestId();
  function guestId() {
    return invite ? '_' + crypto.getRandomValues(new Uint16Array(1))[0].toString(36) : '';
  }
  const t = (zh, en, it) => ({ zh, it })[document.documentElement.lang.slice(0, 2)] || en;
  let active,
    generation = 0,
    joining = false,
    guest = !!invite,
    timeout,
    panel;
  const scripts = (window.DDB.collabScripts ||= {});
  function load(name) {
    return (scripts[name] ||= new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.onload = resolve;
      script.onerror = () => {
        delete scripts[name];
        reject(Error(name));
      };
      script.src = 'assets/js/' + name + '.js';
      document.head.appendChild(script);
    }));
  }
  function stop() {
    generation++;
    joining = false;
    clearTimeout(timeout);
    panel?.remove();
    active?.stop();
    active = null;
    button.textContent = 'P2P';
    delete button.dataset.host;
    if (location.hash === '#/tools/er?join=' + invite) window.history.replaceState(null, '', '#/tools/er');
    button.title = t('多人协作', 'Collaborate', 'Collabora');
    if (guest) {
      guest = false;
      editor.restore();
    }
    editor.toolbar();
  }
  function show() {
    if (!active) return;
    panel?.remove();
    panel = document.createElement('dialog');
    panel.className = 'collab-panel';
    panel.dataset.i18nSkip = '';
    const title = document.createElement('h3');
    title.textContent = t('邀请协作', 'Invite editors', 'Invita a collaborare');
    const note = document.createElement('p');
    note.textContent = t(
      '持链接者均可编辑。房主离开后自动交接，所有人离开后房间关闭。',
      'Anyone with the link can edit. Hosting transfers automatically until everyone leaves.',
      'Chi ha il link può modificare. Il ruolo di host passa automaticamente finché rimane qualcuno.',
    );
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
    const copy = action(t('复制链接', 'Copy link', 'Copia link'), async () => {
      input.select();
      try {
        await navigator.clipboard.writeText(input.value);
        copy.textContent = t('已复制', 'Copied', 'Copiato');
      } catch {
        document.execCommand('copy');
      }
    });
    action(t('离开协作', 'Leave room', 'Esci'), () => {
      previous = invite;
      stop();
    });
    const roster = document.createElement('section'),
      diagnostic = document.createElement('p');
    function list() {
      if (!active || !roster.isConnected) return;
      diagnostic.textContent = button.title + ' · ' + (button.dataset.vault || '');
      roster.replaceChildren();
      for (const member of active.roster()) {
        const b = document.createElement('button');
        b.className = 'btn btn--sm';
        b.textContent =
          (member.leader ? '★ ' : '') +
          member.name +
          ' · ' +
          (member.direct ? 'RTC' : 'Relay') +
          ' · ' +
          (member.ms ?? '…') +
          ' ms · ' +
          WS.t('Follow', 'Segui', '跟随');
        b.onclick = () => {
          editor.follow(member.id);
          panel.close();
        };
        roster.append(b);
        if (active.host) {
          const hand = document.createElement('button'),
            remove = document.createElement('button');
          hand.textContent = '★';
          hand.title = WS.t('Transfer hosting', 'Trasferisci ruolo', '转让房主');
          hand.onclick = () => {
            active.transfer(member.id);
            panel.close();
          };
          remove.textContent = '×';
          remove.title = WS.t('Disconnect', 'Disconnetti', '断开连接');
          remove.onclick = () => {
            if (
              confirm(
                WS.t(
                  'Disconnect this session? Start a new room to invalidate access to future edits.',
                  'Disconnettere? Crea una nuova stanza per escludere accessi futuri.',
                  '断开此会话？如需阻止旧链接查看后续更改，请更换房间。',
                ),
              )
            )
              active.remove(member.id);
          };
          for (const el of [hand, remove]) {
            el.className = 'btn btn--sm';
            roster.append(el);
          }
        }
        roster.append(document.createElement('br'));
      }
    }
    action(WS.t('Read-only link', 'Link sola lettura', '只读链接'), async () => {
      try {
        input.value = await active.shareView();
        input.select();
        note.textContent = WS.t(
          'Read only · while this page stays open',
          'Sola lettura · mantieni aperta questa pagina',
          '只读观看 · 请保持本页在线',
        );
      } catch (e) {
        alert(e.message);
      }
    });
    action(WS.t('Revoke viewers', 'Revoca spettatori', '撤销只读链接'), () => {
      active.revoke();
      input.value = active.link;
      note.textContent = WS.t('Editors only', 'Solo editor', '编辑链接');
    });
    action('QR', async () => {
      const src = await (await WS.extras()).QRCode.toDataURL(input.value, { width: 200 });
      const img = new Image();
      img.src = src;
      panel.querySelector('img')?.remove();
      panel.append(img);
    });
    action(WS.t('Private server', 'Server privato', '私人服务器'), () => {
      const token = prompt(
        WS.t(
          'Backup future rooms to this private server. Enter token or clear to disable.',
          'Backup delle prossime stanze. Token o vuoto per disattivare.',
          '将以后加入的房间备份到本站私人服务器。输入令牌，留空关闭。',
        ),
      );
      if (token === null) return;
      if (token) sessionStorage.setItem('ddb:vault', token);
      else sessionStorage.removeItem('ddb:vault');
    });
    if (active.host)
      action(WS.t('Rotate invitation', 'Nuovo invito', '更换邀请链接'), () => {
        if (
          !active?.host ||
          !confirm(
            WS.t(
              'Start a separate room with this model? Send the new link to trusted editors. Previous participants retain their old copy.',
              'Creare una nuova stanza? Condividi il nuovo link. La copia precedente rimane ai partecipanti.',
              '用当前模型创建新房间？请把新链接发给可信编辑者，旧房间只保留原副本。',
            ),
          )
        )
          return;
        panel.remove();
        active.stop();
        active = null;
        previous = null;
        start();
      });
    panel.append(title, note, input, actions, diagnostic, roster);
    const close = action(t('关闭', 'Close', 'Chiudi'), () => panel.close());
    panel.append(close);
    active.ping();
    list();
    const poll = setInterval(() => {
      if (!roster.isConnected || !panel.open) clearInterval(poll);
      else list();
    }, 1200);
    document.body.append(panel);
    panel.showModal();
    input.select();
  }
  async function start(id) {
    if (!crypto.subtle) {
      stop();
      return alert(
        t(
          '协作需要 HTTPS 或 localhost',
          'Use HTTPS or localhost to collaborate',
          'Usa HTTPS o localhost per collaborare',
        ),
      );
    }
    const token = ++generation;
    joining = true;
    button.textContent = 'P2P …';
    const fail = () => {
      if (token !== generation) return;
      stop();
      alert(
        t(
          '无法连接协作项目，请检查网络或邀请链接。',
          'Cannot join. Check your network and invitation.',
          'Connessione non riuscita. Verifica rete e invito.',
        ),
      );
    };
    timeout = setTimeout(fail, 25000);
    try {
      await Promise.all([load('peerjs.min').catch(() => {}), load('sync.min')]);
      if (token !== generation) return;
      const session = await window.startCollab(
        {
          ...editor,
          fail,
          removed() {
            if (token === generation) {
              stop();
              alert(WS.t('Disconnected by host', 'Disconnesso dal proprietario', '房主已断开此会话'));
            }
          },
          vault(ok) {
            button.dataset.vault = ok ? 'Backup ✓' : 'Backup ×';
          },
          status(ready, count, direct, relay, isHost) {
            if (token !== generation) return;
            if (ready) clearTimeout(timeout);
            button.dataset.host = String(isHost);
            const text = !ready ? 'P2P …' : (isHost ? '★ ' : '● ') + 'P2P · ' + (count + 1);
            if (button.textContent !== text) button.textContent = text;
            button.title =
              (isHost ? t('房主', 'Host', 'Host') : t('编辑者', 'Editor', 'Editor')) +
              ' · WebRTC × ' +
              direct +
              (relay ? ' · ' + t('加密中继', 'Encrypted relay', 'Relay cifrato') : '');
            editor.toolbar();
          },
        },
        id,
      );
      if (token !== generation) return session.stop();
      active = session;
      joining = false;
      editor.toolbar();
      if (!id) {
        invite = session.link.split('?join=')[1];
        window.history.replaceState(null, '', '#/tools/er?join=' + invite);
        try {
          sessionStorage.setItem('ddb-owner-' + invite.split('.')[0], '1');
        } catch {}
        show();
      }
    } catch (e) {
      console.warn(e);
      fail();
    }
  }
  function toggle() {
    if (active) return show();
    if (joining) return stop();
    if (previous) {
      const room = previous;
      previous = null;
      if (
        confirm(
          t(
            '重新加入上次协作并同步最新改动？',
            'Rejoin the last room and sync changes?',
            'Rientrare nella stanza e sincronizzare le modifiche?',
          ),
        )
      ) {
        window.history.replaceState(null, '', '#/tools/er?join=' + room);
        join(true);
        return;
      }
    }
    if (
      confirm(
        t(
          '允许持链接者编辑当前 ER 图？使用 WebRTC 和加密公共中继。',
          'Allow anyone with the link to edit this ER diagram via WebRTC and an encrypted public relay?',
          'Consentire a chi ha il link di modificare il diagramma tramite WebRTC e relay pubblico cifrato?',
        ),
      )
    )
      start();
  }
  function join(resume) {
    const next = invitation();
    if (!next || ((active || joining) && next === invite)) return;
    if (active || joining) stop();
    invite = next;
    guest = true;
    suffix = guestId();
    editor.lock();
    let owner = false;
    try {
      owner = sessionStorage.getItem('ddb-owner-' + next.split('.')[0]) === '1';
    } catch {}
    if (
      resume === true ||
      owner ||
      confirm(
        t(
          '加入多人编辑？仅打开可信链接。你的个人草稿会保留。',
          'Join this shared editor? Only open trusted links. Your local draft is preserved.',
          'Partecipare alla modifica? Apri solo link fidati. La tua bozza sarà conservata.',
        ),
      )
    )
      start(invite);
    else stop();
  }
  return {
    toggle,
    join,
    stop,
    get active() {
      return !!active;
    },
    cursor: (p) => active?.cursor(p),
    get suffix() {
      return guest ? suffix : '';
    },
    get guest() {
      return guest;
    },
    get undo() {
      return active?.undo;
    },
    update(typing) {
      active?.update(typing);
    },
  };
};
