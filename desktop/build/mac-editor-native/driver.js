// Copied only into the isolated QA build. Never part of the production frontend.
;(async () => {
  const local = location.hostname === 'localhost' || location.hostname === '127.0.0.1'
  const native = location.protocol === 'tauri:' && location.hostname === 'localhost'
  if (!native && !local) return
  const send = async payload => native
    ? window.__TAURI_INTERNALS__.invoke('qa_editor', {payload: JSON.stringify(payload)})
    : window.qaEditorPhase(payload)
  const tools = {
    er: ['[data-act=add-entity]', 'Airport'],
    noer: ['[data-act=add-col]', 'Passenger'],
    translater: ['[data-tr=add-table]', 'Booking'],
    ra: ['[data-kind=relation]', 'Departure']
  }
  const names = Object.keys(tools)
  const selector = tool => tool === 'noer' ? '#noerNodes [data-head]' : '#'+tool+'Nodes [data-node]'
  const check = (v, msg) => {if (!v) throw Error(msg)}
  let context = 'init'
  const bugs = []
  addEventListener('error', e => { if(e.message) bugs.push(e.message) })
  addEventListener('unhandledrejection', e => bugs.push(String(e.reason)))
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
  const wait = async (test, msg) => {
    const end = performance.now() + 15000
    do {
      check(!bugs.length, bugs.join('; '))
      const value = await test()
      if (value) return value
      await frame()
    } while (performance.now() < end)
    throw Error('timeout '+msg)
  }
  const $ = sel => document.querySelector(sel)
  const find = (sel, last = false) => wait(() => {
    const matches = [...document.querySelectorAll(sel)].filter(e => e.getClientRects().length && !e.disabled)
    return matches.at(last ? -1 : 0)
  }, sel)
  const ready = async () => {
    await frame()
    await wait(() => !window.nkMotion?.count(), 'animation settle')
  }
  const visit = async tool => {
    context = 'visit '+tool
    const hash = '#/tools/'+tool
    if (location.hash !== hash) location.hash = hash
    await find(tools[tool]?.[0] || (tool==='settings' ? '[data-upgrade-backup]' : '#sort'))
    await ready()
  }
  const item = (tool,d) => {
    if (!d) return
    if (tool==='translater') return d.tables.at(-1)
    if (tool==='er') return d.model.entities.at(-1)
    if (tool==='noer') {
      const row = structuredClone(d.model.collections.at(-1))
      if (row) for (const field of row.fields) field.ref ??= ''
      return row
    }
    return d.model.root
  }
  const read = tool => item(tool, WS.get(tool))
  const matches = (tool,d,generation) => item(tool,d)?.name?.toLowerCase() === (tools[tool][1]+generation).toLowerCase()
  const key = (el,key,code=key,opts={}) => {
    for(const type of ['keydown','keyup']) el.dispatchEvent(new KeyboardEvent(type,{bubbles:true,cancelable:true,key,code,...opts}))
  }
  const fill = (el,text,enter=false) => {
    el.focus()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,text)
    el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:text}))
    el.dispatchEvent(new Event('change',{bubbles:true}))
    if (enter) key(el,'Enter')
    el.blur()
  }
  const move = async (tool,offset) => {
    const sel = selector(tool)
    const el = await find(sel)
    const box = el.getBoundingClientRect()
    const x = box.x+box.width/2, y = box.y+Math.min(16,box.height/2)
    const mouse = (target,type,step) => target.dispatchEvent(new PointerEvent(type,{
      bubbles:true,cancelable:true,button:type==='pointermove'?-1:0,buttons:type==='pointerup'?0:1,
      pointerType:'mouse',pointerId:1,isPrimary:true,clientX:x+step*offset/12,clientY:y+step*offset/24
    }))
    mouse(el,'pointerdown',0)
    for(let i=1;i<=12;i++) { mouse($(sel),'pointermove',i); await frame() }
    mouse($(sel),'pointerup',12)
    await wait(() => Math.abs($(sel).getBoundingClientRect().x-box.x)>20,'canvas drag')
  }
  const flush = async () => {
    if(native) {
      check(window.nkDisk,'missing SQLite backend')
      await wait(()=>!nkDisk.needsFlush && !nkDisk.failed,'durable SQLite commit')
    }
    check(!WS.writeFailed,'commit failed')
  }
  const edit = async (tool, generation, offset) => {
    await visit(tool)
    const create = generation==='Original'
    context = 'edit '+tool
    if (create) (await find(tools[tool][0])).click()
    const value = tools[tool][1]+generation
    if (tool==='translater') {
      fill(await find('input[data-table-name]',true),value,true)
      if (create) fill(await find('input[data-attr-input]',true),'ticket',true)
      ;(await find('.tr-view-toggle')).click()
      await wait(()=>[...document.querySelectorAll('td,span,div')].some(el=>el.textContent.trim()==='ticket' && el.getClientRects().length),'SQL column')
      ;(await find('.tr-view-toggle')).click()
      await find('input[data-table-name]')
    } else {
      if (!create) {
        const node = await find(selector(tool))
        node.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,buttons:1,pointerType:'mouse',pointerId:1,isPrimary:true}))
        node.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,button:0,buttons:0,pointerType:'mouse',pointerId:1,isPrimary:true}))
        node.click()
      }
      fill(await find('#'+tool+'TabInsp input[data-bind]:not([type=checkbox])'),value)
    }
    await wait(()=>matches(tool,WS.get(tool),generation),'model updated')
    if(tool!=='translater') {
      context = 'drag '+tool
      await ready()
      await move(tool,offset)
    }
    context = 'save '+tool
    if (WS.hasUnsaved) {
      await wait(()=>WS.hasUnsaved(),'dirty')
      ;(await find('#nk-save')).click()
      await wait(()=>!WS.hasUnsaved() && !WS.writeFailed,'commit')
    } else {
      const prev = (await WS.pack()).history[0]?.at||0
      key(document,'s','KeyS',{metaKey:true})
      await wait(async()=>(await WS.pack()).history[0]?.at>prev,'checkpoint')
    }
    await flush()
    const row = read(tool)
    check(matches(tool,WS.get(tool),generation),'stale draft')
    if(tool==='translater') check(row.attrs.length===1 && row.attrs[0].name==='ticket','lost column')
    await send({event:'saved',tool,generation})
    return row
  }
  try {
    localStorage.setItem('nkdb:welcome:4','seen')
    localStorage.setItem('nkdb:workspace-tour:1','done')
    localStorage.setItem('designerdb:v1:lang','en')
    if(!location.hash) location.hash='#/tools/projects'
    await wait(()=>native ? window.__TAURI_INTERNALS__?.invoke : window.qaEditorPhase,'QA binding')
    const plan = JSON.parse(await send({event:'start'}))
    if (plan.pid && new URLSearchParams(location.search).get('project') !== plan.pid) {
      location.replace(location.pathname+'?project='+encodeURIComponent(plan.pid)+'#/tools/projects')
      return
    }
    await wait(()=>window.WS?.list && window.WS?.pack,'workspace mount')
    await visit('projects')
    const pid = WS.id
    if(plan.pid) check(pid===plan.pid,'wrong project')
    const result = {event:'done',pid,rows:{}}
    if (plan.mode==='edit') {
      for (const tool of names) result.rows[tool] = await edit(tool,plan.generation,plan.offset)
    } else if (plan.mode==='open') {
      for(const tool of names) {
        await visit(tool)
        await wait(()=>matches(tool,WS.get(tool),plan.generation),'reopened draft')
        result.rows[tool] = read(tool)
      }
    } else {
      context = 'find checkpoint'
      const original = JSON.stringify((await WS.readProject(pid)).data)
      const history = (await WS.pack()).history
      const old = new Set(WS.list().map(p=>p.id))
      if(plan.mode==='copy') {
        const i = history.findIndex(r=>names.every(t=>matches(t,r.obj.data[t],plan.generation)))
        check(i>=0,'missing saved checkpoint')
        ;(await find('.ws-active details.ws-versions summary')).click()
        ;(await find('[data-do^="versionCopy:'+i+':"]')).click()
        fill(await find('dialog[open] input'),'Recovered original')
        ;(await find('dialog[open] button[value=ok]')).click()
      } else {
        check(plan.mode==='rollback','unknown command')
        const backups = await WS.rollbackHistory.list()
        const entries = backups.filter(r=>r.projectId===pid)
        let selected
        for (const entry of entries) {
          const saved = await WS.rollbackHistory.archive(entry.id)
          if (names.every(t=>matches(t,saved.data[t],plan.generation))) {selected=entry;break}
        }
        check(selected,'no pre-rollback generation')
        await visit('settings')
        const box = await find('[data-upgrade-backup]')
        if(!box.open) box.querySelector('summary').click()
        const select = await find('[data-rollback-history] select')
        select.value = selected.id
        select.dispatchEvent(new Event('change',{bubbles:true}))
        check(select.value===selected.id,'wrong archive')
        ;(await find('[data-rollback-history] button')).click()
      }
      context = 'recover independent copy'
      const copy = await wait(()=>WS.list().find(p=>!old.has(p.id)),'copy created')
      await flush()
      check(WS.list().length===old.size+1 && WS.id===pid,'unexpected project change')
      check(JSON.stringify((await WS.readProject(pid)).data)===original,'overwrote live project')
      check(JSON.stringify((await WS.pack()).history)===JSON.stringify(history),'overwrote history')
      result.copy = copy.id
    }
    await flush()
    check(!bugs.length,bugs.join(', '))
    await send(result)
  } catch(e) {
    await send({event:'failed',context,error:String(e),hash:location.hash,stack:String(e.stack).slice(0,450)})
  }
})()
