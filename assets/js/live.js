window.DDB.liveShare = function (button, snapshot) {
  let host, timer, link;
  const viewers = new Set();
  const t = (zh, en, it) => ({ zh, it })[document.documentElement.lang.slice(0, 2)] || en;
  function status() {
    button.textContent = host ? '● P2P · ' + viewers.size : 'P2P';
  }
  function stop() {
    clearTimeout(timer);
    const old = host;
    host = link = null;
    viewers.clear();
    if (old) old.destroy();
    status();
  }
  function show() {
    const reply = prompt(t('只读直播 · 持链接者均可观看。复制链接，或输入 STOP 停止分享。',
      'Read-only live diagram for anyone with this link. Copy it or type STOP to end.',
      'Diagramma in diretta per chi ha il link. Copialo o digita STOP per terminare.'), link);
    if (reply && reply.trim().toUpperCase() === 'STOP') stop();
  }
  function toggle() {
    if (link) return show();
    if (host) return stop();
    if (!confirm(t('通过 PeerJS 联网分享当前 ER 图及后续改动？再次点击 P2P 可结束。',
      'Share this ER diagram and its changes via PeerJS? Click P2P again to end.',
      'Condividere il diagramma ER e le modifiche tramite PeerJS? Premi di nuovo P2P per terminare.'))) return;
    const peer = host = new Peer('ddb-' + crypto.randomUUID(), {secure: true});
    button.textContent = 'P2P …';
    function failed() {
      if (host !== peer) return;
      stop();
      alert(t('分享连接失败', 'Sharing failed', 'Connessione non riuscita'));
    }
    peer.on('error', failed);
    peer.on('disconnected', failed);
    peer.on('open', id => {
      if (host !== peer) return;
      const base = location.protocol === 'file:' ? 'https://deepdbweb.vercel.app/' : location.href;
      link = new URL('assets/live.html', base).href + '#' + id + '/' + document.documentElement.lang;
      status();
      show();
    });
    peer.on('connection', conn => {
      conn.on('open', () => {
        if (host !== peer) return conn.close();
        viewers.add(conn);
        status();
        conn.send(snapshot());
      });
      const remove = () => { viewers.delete(conn); status(); };
      conn.on('close', remove);
      conn.on('error', remove);
    });
  }
  function update() {
    if (!viewers.size || timer) return;
    timer = setTimeout(() => {
      timer = null;
      const svg = snapshot();
      viewers.forEach(conn => { if (conn.open) conn.send(svg); });
    }, 180);
  }
  return {toggle, update, stop};
};
