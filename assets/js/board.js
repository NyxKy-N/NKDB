/* Canvas controls. Route-local selection and shared annotations. */
window.boardTools = function ({
  resetCache,
  root,
  canvas,
  world,
  state,
  all,
  geo,
  node,
  select,
  refresh,
  applyView,
  fitView,
  center,
  findAttr,
  positions,
  commit,
  edges,
  live,
  svg,
}) {
  const { t } = WS;
  let ids = new Set(),
    clip = [],
    space = false,
    dragBox,
    batch,
    move,
    follow = null,
    remote = new Map();
  const uid = DDB.util.uid,
    esc = DDB.util.esc;
  const config = WS.json('canvas', {}),
    saveConfig = () => WS.set('canvas', config);
  const tool = document.createElement('button');
  tool.className = 'btn btn--sm';
  tool.type = 'button';
  tool.dataset.board = 'tools';
  tool.textContent = '✦ ' + t('Canvas', 'Tela', '画布');
  root.querySelector('[data-act=live]').after(tool);
  const status = document.createElement('div');
  status.className = 'board-status';
  status.dataset.i18nSkip = '';
  canvas.append(status);
  config.map ??= true;
  const updateMap = window.nkMap(canvas,world,state,applyView,fitView,'er',()=>config.map);
  const marks = document.createElement('div');
  marks.className = 'board-marks';
  marks.dataset.i18nSkip = '';
  world.append(marks);
  const cursors = document.createElement('div');
  cursors.className = 'board-cursors';
  cursors.dataset.i18nSkip = '';
  world.append(cursors);
  const rect = () => canvas.getBoundingClientRect();
  const point = (e) => ({
    x: (e.clientX - rect().left - state.view.x) / state.view.s,
    y: (e.clientY - rect().top - state.view.y) / state.view.s,
  });
  const list = () =>
    all()
      .filter((x) => x.ntype !== 'isa')
      .map((x) => x.node);
  const selected = () => list().filter((n) => (ids.size ? ids.has(n.id) : n.id === state.selected?.id));
  const locked = (id) => !!(state.model.locked || []).find((x) => x.id === id);
  const labels = new Map(), highlights = new Map();
  function highlight() {
    const selected = new Map();
    for (const [key, peer] of remote) {
      if (peer.selected) selected.set(peer.selected, peerColor(key));
    }
    for (const [id, el] of highlights) {
      if (!selected.has(id) || !world.contains(el)) {
        el.classList.remove('peer-selected');
        el.style.removeProperty('--peer-color');
        highlights.delete(id);
      }
    }
    for (const [id, color] of selected) {
      const el = highlights.get(id) || world.querySelector('.er-node[data-node="' + CSS.escape(id) + '"]');
      if (!el) continue;
      highlights.set(id, el);
      el.style.setProperty('--peer-color', color);
      el.classList.add('peer-selected');
    }
  }
  function paint() {
    if (remote.size) highlight();
    cursors.style.setProperty('--pointer-scale', 1 / Math.max(0.1, state.view.s));
    const nodes = list(),
      box = rect(),
      v = state.view;
    if (nodes.length > 90 || canvas.dataset.culling) {
      canvas.dataset.culling = '1';
      for (const el of world.querySelectorAll('[data-node],[data-attr-node]')) {
        const tr = el.style.transform.match(/translate\(([-.0-9]+)px,\s*([-.0-9]+)px/);
        if (!tr) continue;
        const x = +tr[1] * v.s + v.x,
          y = +tr[2] * v.s + v.y,
          pad = 350 * Math.max(1, v.s);
        el.classList.toggle(
          'ws-marker-off',
          x < -pad || x > box.width + pad || y < -pad || y > box.height + pad,
        );
      }
    }
    root.querySelectorAll('[data-node]').forEach((el) => {
      el.classList.toggle('ws-selected', ids.has(el.dataset.node));
      el.classList.toggle('ws-locked', locked(el.dataset.node));
    });
    updateMap();
    marks.replaceChildren();
    for (const item of state.model.annotations || []) {
      if (item.resolved || item.parentId) continue;
      const target = nodes.find((x) => x.id === item.target);
      const el = document.createElement('button');
      el.className = 'ws-note' + (item.region ? ' region' : '');
      el.textContent = item.name;
      el.style.left = (target?.x || 0) + item.x + 'px';
      el.style.top = (target?.y || 0) + item.y + 'px';
      if (/^#[a-f0-9]{6}$/i.test(item.color)) el.style.background = item.color;
      el.onpointerdown = (e) => {
        e.stopPropagation();
        const { x, y } = point(e),
          a = item.x,
          b = item.y;
        el.setPointerCapture(e.pointerId);
        let moved = false;
        el.onpointermove = (ev) => {
          const p = point(ev);
          if (Math.hypot(p.x - x, p.y - y) < 3) return;
          moved = true;
          item.x = a + p.x - x;
          item.y = b + p.y - y;
          el.style.left = (target?.x || 0) + item.x + 'px';
          el.style.top = (target?.y || 0) + item.y + 'px';
        };
        el.onpointerup = () => {
          el.onpointermove = null;
          if (!moved) return discussion(item.id);
          changed();
        };
      };
      marks.append(el);
    }
    status.textContent = ids.size
      ? '× ' + ids.size
      : follow
        ? '◎ ' + (remote.get(follow)?.name || '')
        : space
          ? '✋'
          : '';
  }
  function changed() {
    commit();
    refresh();
    paint();
  }
  function jump(x, y) {
    const r = rect();
    state.view.x = r.width / 2 - x * state.view.s;
    state.view.y = r.height / 2 - y * state.view.s;
    applyView();
    paint();
  }
  function copy() {
    clip = structuredClone(selected());
  }
  function paste() {
    if (!clip.length) return;
    const map = new Map(),
      items = structuredClone(clip);
    function fresh(o) {
      if (!o || typeof o !== 'object') return;
      if (o.id) {
        const k = uid('copy');
        map.set(o.id, k);
        o.id = k;
      }
      Object.values(o).forEach(fresh);
    }
    fresh(items);
    function refs(o) {
      if (!o || typeof o !== 'object') return;
      for (const k in o) {
        if (k.endsWith('Id') && map.has(o[k])) o[k] = map.get(o[k]);
        else refs(o[k]);
      }
    }
    refs(items);
    ids.clear();
    for (const n of items) {
      n.x += 52;
      n.y += 52;
      n.name = DDB.util.uniqueName(
        n.name + '_copy',
        list().map((x) => x.name),
      );
      ids.add(n.id);
      (n.participants ? state.model.relationships : state.model.entities).push(n);
    }
    changed();
    clip = structuredClone(items);
  }
  function lock() {
    const set = new Set(selected().map((n) => n.id)),
      locked = state.model.locked || [];
    const enabled = locked.some((l) => set.has(l.id));
    state.model.locked = locked.filter((l) => !set.has(l.id));
    if (!enabled) for (const id of set) state.model.locked.push({ id });
    changed();
  }
  function align(axis, space) {
    const nodes = selected()
      .filter((n) => !locked(n.id))
      .sort((a, b) => a[axis] - b[axis]);
    if (nodes.length < 2) return;
    const min = nodes[0][axis],
      d = space ? (nodes.at(-1)[axis] - min) / (nodes.length - 1) : 0;
    nodes.forEach((n, i) => (n[axis] = Math.round(min + i * d)));
    changed();
  }
  function discussion(id) {
    const d=document.createElement('dialog');
    d.className='ws-dialog nk-discussion';d.dataset.i18nSkip='';
    const current=()=>state.model.annotations||[];
    const get=()=>current().find(n=>n.id===id);
    function control(text,fn){
      const b=document.createElement('button');b.type='button';b.className='btn btn--sm';b.textContent=text;b.onclick=fn;d.append(b);
    }
    function draw(){
      d.replaceChildren();
      control(t('Close','Chiudi','关闭'),()=>d.close());
      if(!id){
        for(const n of current().filter(n=>!n.parentId)){
          const title=(n.resolved?'✓ ':'')+n.name;
          const line=document.createElement('p');d.append(line);
          control(title,()=>{id=n.id;draw()});
        }
        return;
      }
      const root=get();if(!root){d.close();return}
      for(const row of [root,...current().filter(n=>n.parentId===id).sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id))]){
        const h=document.createElement('small'),p=document.createElement('p');
        h.textContent=[row.author,row.at?new Date(row.at).toLocaleString():''].filter(Boolean).join(' · ');
        p.textContent=row.name;d.append(h,p);
      }
      const input=document.createElement('textarea');
      input.placeholder=t('Reply · @name','Rispondi · @nome','回复 · @昵称');
      input.maxLength=4000;input.setAttribute('aria-label',input.placeholder);
      d.append(input);
      control(t('Reply','Rispondi','回复'),()=>{
        const parent=get();if(!parent||!input.value.trim())return;
        parent.resolved=false;
        current().push({id:uid('reply'),parentId:id,name:input.value.trim(),author:WS.json('nickname',''),at:Date.now(),x:0,y:0,target:'',color:'',region:false,resolved:false});
        changed();draw();
      });
      control(t('Edit','Modifica','编辑'),async()=>{
        const n=get();if(!n)return;
        const text=await WS.ask(t('Note','Nota','便签'),n.name);
        if(text?.trim()){n.name=text.trim();changed();draw()}
      });
      control(root.resolved?t('Reopen','Riapri','重新打开'):t('Resolve','Risolvi','解决'),()=>{
        const n=get();if(!n)return;n.resolved=!n.resolved;changed();draw();
      });
      control(t('Locate','Localizza','定位'),()=>{
        const n=get();if(!n)return;const target=list().find(x=>x.id===n.target);
        jump((target?.x||0)+n.x,(target?.y||0)+n.y);d.close();
      });
    }
    document.body.append(d);d.onclose=()=>d.remove();draw();d.showModal();
  }
  async function note(region = false) {
    const text = await WS.ask(t('Note / comment', 'Nota / commento', '便签 / 评论'));
    if (!text) return;
    const n = selected()[0],
      p = center();
    (state.model.annotations ||= []).push({
      id: uid('note'),
      name:text, author:WS.json('nickname',''), at:Date.now(),
      target: n?.id || '',
      x: n ? 185 : p.x,
      y: n ? -44 : p.y,
      region,
      color: config.color || '#fff0ae',
      resolved: false,
    });
    changed();
  }
  function panel(search = false) {
    const d = document.createElement('dialog');
    d.className = 'ws-dialog board-toolbox';
    d.dataset.i18nSkip = '';
    d.setAttribute('aria-labelledby', 'board-toolbox-title');
    function make(tag, parent, text, cls) {
      const el = document.createElement(tag);
      if (text) el.textContent = text;
      if (cls) el.className = cls;
      parent.append(el);
      return el;
    }
    const top = make('div', d, null, 'ct-top');
    make('h2', top, t('Canvas tools', 'Strumenti della tela', '画布工具')).id = 'board-toolbox-title';
    make('button', top, t('Close', 'Chiudi', '关闭')).onclick = () => d.close();
    const q = make('input', d);
    q.type = 'search';
    q.placeholder = t(
      'Find an entity, relationship or attribute',
      'Cerca entità, associazione o attributo',
      '查找实体、联系或属性',
    );
    q.setAttribute('aria-label', q.placeholder);
    const results = make('div', d, null, 'ct-results');
    const tabs = make('div', d, null, 'ct-tabs');
    const sections = [];
    let actions;
    function group(name) {
      const tab = make('button', tabs, name);
      const section = make('div', d, null, 'ct-section');
      sections.push({ tab, section });
      tab.onclick = () =>
        sections.forEach((item) => {
          item.section.hidden = item.tab !== tab;
          item.tab.setAttribute('aria-pressed', String(item.tab === tab));
        });
      if (sections.length === 1) tab.click();
      else {
        section.hidden = true;
        tab.setAttribute('aria-pressed', 'false');
      }
      actions = section;
    }
    function btn(label, fn, where = actions, enabled = true) {
      const el = make('button', where, label);
      el.disabled = !enabled;
      el.onclick = () => {
        d.close();
        fn();
      };
      return el;
    }
    function field(name, control) {
      const label = make('label', actions, null, 'ct-field');
      make('span', label, name);
      label.append(control);
    }
    function toggle(key, name, refresh) {
      const control = document.createElement('input');
      control.type = 'checkbox';
      control.checked = !!config[key];
      control.onchange = () => {
        config[key] = control.checked;
        saveConfig();
        refresh?.();
      };
      field(name, control);
    }
    function hint(text) {
      make('p', actions, text, 'ct-hint');
    }
    function row() {
      return make('div', actions, null, 'ct-grid');
    }
    q.oninput = () => {
      results.replaceChildren();
      results.hidden = !q.value;
      if (!q.value) return;
      for (const n of list()) {
        const attrs = n.attributes.flatMap((a) => [a, ...(a.children || [])]);
        const attr = q.value && attrs.find((a) => a.name.toLowerCase().includes(q.value.toLowerCase()));

        if (!attr && !n.name.toLowerCase().includes(q.value.toLowerCase())) continue;
        btn(
          n.name + (attr ? ' / ' + attr.name : ''),
          () => {
            ids.clear();
            select(n.participants ? 'relationship' : 'entity', n.id, attr?.id);
            jump(n.x + 80, n.y + 40);
          },
          results,
        );
      }
      if (!results.childElementCount)
        make('p', results, t('No matches', 'Nessun risultato', '没有找到匹配项'));
    };
    q.oninput();
    q.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.isComposing) results.querySelector('button')?.click();
    };
    const nodes = selected(),
      count = nodes.length,
      movable = nodes.filter((n) => !locked(n.id)).length;
    group(t('Edit', 'Modifica', '编辑'));
    hint(
      count
        ? t('Selected objects', 'Oggetti selezionati', '已选对象') + ' · ' + count
        : t(
            'Select an object on the canvas to copy or lock it.',
            'Seleziona un oggetto sulla tela per copiarlo o bloccarlo.',
            '先在画布上选择对象，再复制或锁定。',
          ),
    );
    const edit = row();
    btn(t('Copy', 'Copia', '复制'), copy, edit, count > 0);
    btn(t('Paste', 'Incolla', '粘贴'), paste, edit, clip.length > 0);
    btn(
      nodes.some((n) => locked(n.id))
        ? t('Unlock', 'Sblocca', '解锁')
        : t('Lock position', 'Blocca posizione', '锁定位置'),
      lock,
      edit,
      count > 0,
    );
    make('h3', actions, t('Annotations', 'Annotazioni', '标注'));
    const notes = row();
    if(state.model.annotations?.length)btn(t('Comments','Commenti','评论列表'),()=>discussion(),notes);
    btn(t('Add note', 'Aggiungi nota', '添加便签'), () => note(), notes);
    btn(t('Mark an area', 'Delimita area', '标记区域'), () => note(true), notes);
    const color = document.createElement('input');
    color.type = 'color';
    color.value = config.color || '#fff0ae';
    color.oninput = () => {
      config.color = color.value;
      saveConfig();
    };
    field(t('New annotation color', 'Colore delle nuove annotazioni', '新标注颜色'), color);
    group(t('Layout', 'Disposizione', '布局'));
    hint(
      t(
        'Shift-drag to select. Align 2 or more unlocked objects, or distribute 3 or more.',
        'Trascina con Maiusc per selezionare. Servono 2 oggetti non bloccati per allineare, 3 per distribuire.',
        '按住 Shift 拖动框选。对齐需至少 2 个未锁定对象，等距分布需 3 个。',
      ),
    );
    const layout = row();
    btn(t('Align tops', 'Allinea in alto', '顶端对齐'), () => align('y'), layout, movable >= 2);
    btn(t('Align left', 'Allinea a sinistra', '左侧对齐'), () => align('x'), layout, movable >= 2);
    btn(
      t('Space horizontally', 'Distribuisci in orizzontale', '水平等距分布'),
      () => align('x', true),
      layout,
      movable >= 3,
    );
    btn(
      t('Space vertically', 'Distribuisci in verticale', '垂直等距分布'),
      () => align('y', true),
      layout,
      movable >= 3,
    );
    make('h3', actions, t('Attributes', 'Attributi', '属性'));
    const attrs = row();
    btn(
      t('Reset positions', 'Ripristina posizioni', '重置属性位置'),
      () => {
        resetCache();
        for (const n of selected())
          for (const attr of n.attributes.flatMap((a) => [a, ...(a.children || [])]))
            attr.x = attr.y = attr.ox = attr.oy = null;
        changed();
      },
      attrs,
      nodes.some((n) => n.attributes.length),
    );
    btn(
      t('Rotate label', 'Ruota etichetta', '切换名称方向'),
      () => {
        const a = findAttr(state.selectedAttr);
        if (a) {
          const dirs = ['up', 'right', 'down', 'left', ''];
          a.labelDir = dirs[(dirs.indexOf(a.labelDir) + 1) % 5];
          changed();
        }
      },
      attrs,
      !!state.selectedAttr,
    );
    hint(
      t(
        'Select an attribute to rotate its label.',
        'Seleziona un attributo per ruotarne l’etichetta.',
        '选中属性后可切换名称方向。',
      ),
    );
    toggle(
      'fan',
      t('Spread attributes in a fan', 'Disponi gli attributi a ventaglio', '扇形排列属性'),
      () => {
        resetCache();
        edges();
      },
    );
    group(t('View', 'Vista', '显示'));
    const view = row();
    btn(t('Fit diagram', 'Mostra tutto', '适应整张图'), () => fitView(), view);
    btn(
      t('Present', 'Presentazione', '演示模式'),
      () => document.documentElement.classList.add('ws-focus'),
      view,
    );
    toggle('map', t('Show minimap', 'Mostra minimappa', '显示小地图'), paint);
    make('h3', actions, t('Connections', 'Collegamenti', '连线'));
    toggle('bridges', t('Draw bridges at crossings', 'Mostra ponti agli incroci', '交叉处显示跨线桥'), edges);
    const opts = document.createElement('select');
    ['straight', 'curve', 'elbow', 'avoid'].forEach((value, i) =>
      opts.add(
        new Option(
          [
            t('Straight', 'Retta', '直线'),
            t('Curve', 'Curva', '曲线'),
            t('Elbow', 'Angolo', '折线'),
            t('Avoid nodes', 'Evita nodi', '避让节点'),
          ][i],
          value,
        ),
      ),
    );
    opts.value = config.lines || 'straight';
    opts.onchange = () => {
      config.lines = opts.value;
      saveConfig();
      edges();
    };
    field(t('Line style', 'Stile delle linee', '线条样式'), opts);
    hint(
      t(
        'Hold Space and drag to pan. Press Esc to exit presentation.',
        'Trascina con Spazio per spostare la vista. Esc per uscire dalla presentazione.',
        '按住空格拖动画布，按 Esc 退出演示。',
      ),
    );
    group(t('Export', 'Esporta', '导出'));
    make('h3', actions, t('PNG image', 'Immagine PNG', 'PNG 图片'));
    toggle('transparent', t('Transparent background', 'Sfondo trasparente', '透明背景'));
    toggle('hd', t('High resolution (4×)', 'Alta risoluzione (4×)', '高清分辨率（4 倍）'));
    const output = row();
    btn(
      t('Export PNG', 'Esporta PNG', '导出 PNG'),
      () => root.querySelector('[data-act="export-png"]').click(),
      output,
    ).className = 'ct-primary';
    btn(t('Open report', 'Apri relazione', '打开报告'), () => (location.hash = '#/tools/report'), output);
    const help = make('details', d);
    make('summary', help, t('Keyboard and mouse', 'Tastiera e mouse', '键盘与鼠标操作'));
    for (const [keys, desc] of [
      ['Shift', t('Drag to select', 'Trascina per selezionare', '拖动框选')],
      ['Alt', t('Drag labels or cardinalities', 'Trascina etichette o cardinalità', '拖动名称或基数')],
      [
        'Shift + Alt',
        t(
          'Drag a cardinality to bend the line',
          'Trascina la cardinalità per piegare la linea',
          '拖动基数设置连线转折点',
        ),
      ],
      ['Space', t('Drag to pan', 'Trascina per spostare la vista', '拖动画布')],
    ]) {
      const line = make('div', help, null, 'ct-key');
      make('kbd', line, keys);
      make('span', line, desc);
    }
    d.onclose = () => d.remove();
    document.body.append(d);
    d.showModal();
    if (search) q.focus();
    else sections[0].tab.focus();
  }
  tool.onclick = () => panel();
  function stop(e) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (e.target.closest('.nk-map')) return;
      if (e.button !== 0 || e.target.closest('[contenteditable],.ws-note')) return;
      follow = null;
      const n = e.target.closest('[data-node]'),
        attr = e.target.closest('[data-attr-node]'),
        card = e.target.closest('[data-pid]');
      if (e.altKey && (attr || card)) {
        const a = attr
          ? findAttr(attr.dataset.attrId)
          : state.model.relationships.flatMap((r) => r.participants).find((p) => p.id === card.dataset.pid);
        if (a) {
          stop(e);
          if (!live.lease(a.id)) return DDB.ui.toast(t('In use', 'In uso', '其他成员正在拖动'));
          const bend = e.shiftKey && card;
          move = {
            a,
            bend,
            start: point(e),
            x: (bend ? a.bendX : a.labelX) || 0,
            y: (bend ? a.bendY : a.labelY) || 0,
          };
          return;
        }
      }
      if (e.target.closest('button,input,textarea')) return;
      if (space) {
        stop(e);
        move = { pan: true, x: state.view.x, y: state.view.y, sx: e.clientX, sy: e.clientY };
        return;
      }
      if (e.shiftKey) {
        stop(e);
        if (n) {
          const k = n.dataset.node;
          ids.has(k) ? ids.delete(k) : ids.add(k);
          paint();
          return;
        }
        const el = document.createElement('div');
        el.className = 'ws-box';
        world.append(el);
        dragBox = { el, p: point(e) };
        return;
      }
      if (n) {
        const id = n.dataset.node;
        if (!ids.has(id)) {
          ids.clear();
          paint();
        }
        if (locked(id)) {
          stop(e);
          select(n.dataset.ntype, id);
          return;
        }
        if (e.altKey) {
          stop(e);
          ids.add(id);
          copy();
          paste();
          return;
        }
        if (ids.size > 1) {
          stop(e);
          if (
            !live.lease(
              selected()
                .filter((n) => !locked(n.id))
                .map((n) => n.id),
            )
          )
            return DDB.ui.toast(t('In use', 'In uso', '其他成员正在拖动'));
          batch = {
            start: point(e),
            nodes: selected()
              .filter((n) => !locked(n.id))
              .map((n) => ({ n, x: n.x, y: n.y })),
          };
          return;
        }
      } else if (!attr) {
        ids.clear();
        paint();
      }
    },
    true,
  );
  let last = 0, trailing, latest;
  function sendPointer() {
    clearTimeout(trailing);
    trailing = null;
    if (!live.active || !root.isConnected || document.body.dataset.route !== 'er') return;
    last = performance.now();
    live.cursor({
      ...latest,
      view: { ...state.view },
      selected: state.selected?.id || '',
      editing: !!root.querySelector('[contenteditable=true]'),
    });
  }
  canvas.addEventListener('click', e => {
    if (!live.active) return;
    latest = point(e);
    requestAnimationFrame(sendPointer);
  });
  window.addEventListener('pointermove', (e) => {
    if (!root.isConnected || document.body.dataset.route !== 'er') return;
    const p = point(e);
    if (live.active && e.target instanceof Node && canvas.contains(e.target)) {
      latest = p;
      const wait = 40 - (performance.now() - last);
      if (wait <= 0) sendPointer();
      else trailing ??= setTimeout(sendPointer, wait);
    }
    if (dragBox) {
      const { el, p: s } = dragBox;
      const x = Math.min(s.x, p.x),
        y = Math.min(s.y, p.y),
        w = Math.abs(s.x - p.x),
        h = Math.abs(s.y - p.y);
      Object.assign(el.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
      ids = new Set(
        list()
          .filter((n) => n.x <= x + w && n.y <= y + h && n.x + 150 >= x && n.y + 68 >= y)
          .map((n) => n.id),
      );
      paint();
    }
    if (batch) {
      for (const { n, x, y } of batch.nodes) {
        n.x = Math.round(x + p.x - batch.start.x);
        n.y = Math.round(y + p.y - batch.start.y);
      }
      for (const { n } of batch.nodes) {
        const el = world.querySelector('[data-node="' + CSS.escape(n.id) + '"]');
        if (el) el.style.transform = 'translate(' + n.x + 'px,' + n.y + 'px)';
      }
      edges();
    }
    if (move?.pan) {
      state.view.x = move.x + e.clientX - move.sx;
      state.view.y = move.y + e.clientY - move.sy;
      applyView();
    } else if (move) {
      move.a[move.bend ? 'bendX' : 'labelX'] = Math.round(move.x + p.x - move.start.x);
      move.a[move.bend ? 'bendY' : 'labelY'] = Math.round(move.y + p.y - move.start.y);
      edges();
    }
  });
  function up() {
    dragBox?.el.remove();
    dragBox = null;
    if (batch || (move && !move.pan)) {
      live.lease('');
      changed();
    }
    batch = move = null;
  }
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
      space = false;
      paint();
    }
  });
  document.addEventListener(
    'keydown',
    (e) => {
      if (!root.isConnected || DDB.util.inField(e) || document.querySelector('dialog[open]')) return;
      const k = e.key.toLowerCase();
      if (e.code === 'Space') {
        stop(e);
        space = true;
        paint();
      }
      if (e.ctrlKey || e.metaKey) {
        const fn = { c: copy, v: paste, l: lock, f: () => panel(true) }[k];
        if (fn) {
          stop(e);
          fn();
        }
      }
      if (e.shiftKey && e.code === 'Digit1') {
        stop(e);
        fitView();
      }
      if (e.shiftKey && e.code === 'Digit2') {
        stop(e);
        const n = selected()[0];
        if (n) jump(n.x + 85, n.y + 40);
      }
      if (k === 'escape') {
        ids.clear();
        follow = null;
        paint();
      }
    },
    true,
  );
  canvas.addEventListener('pointerover', (e) => {
    const id = e.target.closest('[data-node]')?.dataset.node;
    for (const path of canvas.querySelectorAll('[data-from]'))
      path.classList.toggle('ws-hover', !!id && (path.dataset.from === id || path.dataset.to === id));
  });
  function cursor(id, p) {
    const previous = remote.get(id);
    if (!p) {
      remote.delete(id);
      labels.get(id)?.remove();
      labels.delete(id);
      if (follow === id) follow = null;
    } else {
      remote.set(id, p);
      let el = labels.get(id);
      if (!el) {
        el = document.createElement('span');
        el.style.background = peerColor(id);
        labels.set(id, el);
        cursors.append(el);
      }
      const text = '➤ ' + p.name + (p.editing ? ' ✎' : '');
      if (el.textContent !== text) el.textContent = text;
      el.style.transform = 'translate3d(' + p.x + 'px,' + p.y + 'px,0) scale(var(--pointer-scale,1)) translate(5px,7px)';
    }
    if (previous?.selected !== p?.selected) highlight();
    if (follow === id && p?.view) {
      Object.assign(state.view, p.view);
      applyView();
    }
  }
  return {
    paint,
    config,
    locked,
    cursor,
    follow: (id) => {
      follow = follow === id ? null : id;
      paint();
    },
    yieldDrag(id) {
      if (batch && Array.isArray(id)) {
        for (const { n, x, y } of batch.nodes) Object.assign(n, { x, y });
        batch = null;
        refresh();
        return true;
      }
      if (move?.a?.id === id) {
        move.a[move.bend ? 'bendX' : 'labelX'] = move.x;
        move.a[move.bend ? 'bendY' : 'labelY'] = move.y;
        move = null;
        edges();
        return true;
      }
      return false;
    },
    busy: () => batch || move || dragBox,
  };
};
