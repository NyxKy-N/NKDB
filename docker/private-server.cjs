// Adapt only the Docker WebDAV response. Keep static/desktop bundles byte-for-byte unchanged.
module.exports = function privateServer(source) {
  function replace(from, to) {
    if (source.split(from).length !== 2) throw Error('Private Server integration needs review');
    source = source.replace(from, () => to);
  }
  replace("if (!['localhost', '127.0.0.1'].includes(url.hostname) && url.protocol !== 'https:')",
    "if (!(url.origin === location.origin && /^\\/api\\/projects\\/[\\w-]{1,120}$/.test(url.pathname)) && !['localhost', '127.0.0.1'].includes(url.hostname) && url.protocol !== 'https:')");
  replace('Optional shared backups. Only use a trusted HTTPS server.',
    'Use your NKDB token here. Upload replaces the selected file. Use HTTPS or a trusted private network.');
  replace('Backup opzionali. Usa solo un server HTTPS affidabile.',
    'Usa il token NKDB. Il caricamento sostituisce il file selezionato. Usa HTTPS o una rete privata fidata.');
  replace('可选共享备份，仅使用可信 HTTPS 服务。',
    '请使用 NKDB 令牌。上传会替换选中的文件，请使用 HTTPS 或可信私有网络。');
  replace("input('room', id, 'Project ID'),", "input('room', id, 'Project ID')," +
    "button('davList', t('List projects', 'Elenca progetti', '列出项目'))," +
    "'<select hidden id=\"davFiles\" aria-label=\"WebDAV\"></select>',");
  replace("push: () => server(true),", `push: () => server(true),
      davList: async () => {
        if (new URL(v('server'), location.href).href !== location.origin + '/api/projects/')
          throw Error(t('Use /api/projects/', 'Usa /api/projects/', '请使用 /api/projects/'));
        if (!v('token')) throw Error(t('Enter the access token.', 'Inserisci il token di accesso.', '请输入访问令牌。'));
        const select = document.getElementById('davFiles');
        select.hidden = true;
        const response = await fetch('/api/projects/', {
          headers: { Authorization: 'Bearer ' + v('token') }, redirect: 'error', cache: 'no-store'
        });
        if (!response.ok) throw Error('HTTP ' + response.status);
        const names = await response.json();
        if (!names.length) return toast(t('No projects', 'Nessun progetto', '暂无项目'));
        select.replaceChildren(new Option(t('Choose a project', 'Scegli un progetto', '选择项目'), ''));
        for (const name of names) select.add(new Option(name, name.slice(0, -5)));
        select.onchange = () => {
          if (select.value) document.getElementById('room').value = select.value;
        };
        select.hidden = false;
      },`);
  return source;
};
