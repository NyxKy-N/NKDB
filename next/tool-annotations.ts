import {createPanelStore,reactElement,nativeRef,classNames,mount as mountRoot} from './react-ui'
import {showDialog,closeDialog} from './dialog-motion'
import type {Translate} from './projects'
import {type ToolAnnotation,type ToolViewBookmark,type AnnotationTargetOption,COLORS,safeAnnotationColor,normalizeAnnotations,normalizeSavedViews,addAnnotation,toggleResolveAnnotation,removeAnnotation,addViewBookmark,removeViewBookmark} from './annotation-model'
export * from './annotation-model'

export function openAnnotationsDialog(opts: {
  title: string
  t: Translate
  signal?: AbortSignal
  author?: string
  targets: AnnotationTargetOption[]
  selectedTargetId?: string
  getAnnotations: () => ToolAnnotation[]
  setAnnotations: (next: ToolAnnotation[]) => void
  onLocate?: (targetId: string) => void
}) {
  const {title, t, signal, targets, onLocate} = opts
  const dlg = document.createElement('dialog')
  dlg.className = 'ws-dialog'
  dlg.dataset.i18nSkip = ''

  const panelStore=createPanelStore()
  const items = panelStore.field<ToolAnnotation[]>(normalizeAnnotations(opts.getAnnotations()))
  const filter = panelStore.field<'all' | 'open' | 'resolved'>('all')
  const targetId = panelStore.field(opts.selectedTargetId || '')
  const text = panelStore.field('')
  const color = panelStore.field(COLORS[0])

  const persist = (next: ToolAnnotation[]) => {
    items.value = next
    opts.setAnnotations(next)
  }

  const targetName = (id: string, fallback = '') =>
    targets.find((x) => x.id === id)?.label || fallback || t('General model', 'Modello generale', '整个模型')

  const App = panelStore.view(()=> {
    const visible = items.value.filter((a) =>
      filter.value === 'all' ? true : filter.value === 'resolved' ? !!a.resolved : !a.resolved
    )
    return reactElement('div',{ref:nativeRef({cssText:'display:grid;gap:12px;min-width:min(540px,92vw)'})}, [
      reactElement('header',{ref:nativeRef({cssText:'display:flex;align-items:center;justify-content:space-between;gap:8px'})}, [
        reactElement('b',null,title),
        reactElement('button',{
          type: 'button',
          className:'nk-close',
          'aria-label': t('Close', 'Chiudi', '关闭'),
          onClick: () => closeDialog(dlg)
        }, '×')
      ]),
      reactElement('div',{className:'ws-row',ref:nativeRef({ cssText:'gap:6px;flex-wrap:wrap'})}, [
        (['all', 'open', 'resolved'] as const).map((mode) =>
          reactElement('button',{
            type: 'button',
            className:classNames(['btn btn--sm', {'btn--primary': filter.value === mode}]),
            onClick: () => { filter.value = mode }
          }, mode === 'all'
            ? t(`All (${items.value.length})`, `Tutti (${items.value.length})`, `全部 (${items.value.length})`)
            : mode === 'open'
              ? t(`Open (${items.value.filter((a) => !a.resolved).length})`, `Aperti (${items.value.filter((a) => !a.resolved).length})`, `未解决 (${items.value.filter((a) => !a.resolved).length})`)
              : t(`Resolved (${items.value.filter((a) => a.resolved).length})`, `Risolti (${items.value.filter((a) => a.resolved).length})`, `已解决 (${items.value.filter((a) => a.resolved).length})`))
        )
      ]),
      reactElement('div',{ref:nativeRef({cssText:'display:grid;gap:8px;padding:10px;border:1px solid var(--border);border-radius:10px'})}, [
        reactElement('div',{className:'ws-row',ref:nativeRef({ cssText:'gap:8px;flex-wrap:wrap'})}, [
          reactElement('select',{
            'aria-label': t('Anchor target', 'Elemento collegato', '关联对象'),ref:nativeRef({
            value: targetId.value,
            cssText:'flex:1;min-width:160px',events:{
            onChange: (e: Event) => { targetId.value = (e.target as HTMLSelectElement).value }}})
          }, [
            reactElement('option',{value: ''}, t('General model', 'Modello generale', '整个模型')),
            ...targets.map((opt) => reactElement('option',{value: opt.id}, opt.label))
          ]),
          reactElement('select',{
            'aria-label': t('Tag color', 'Colore etichetta', '标签颜色'),ref:nativeRef({
            value: color.value,events:{
            onChange: (e: Event) => { color.value = (e.target as HTMLSelectElement).value }}})
          }, COLORS.map((c, i) => reactElement('option',{value: c}, t(`Color ${i + 1}`, `Colore ${i + 1}`, `颜色 ${i + 1}`))))
        ]),
        reactElement('textarea',{
          rows: 2,
          placeholder: t('Add a review comment or design note…', 'Aggiungi un commento o una nota…', '添加评审评论或设计批注…'),
          'aria-label': t('Comment text', 'Testo commento', '评论内容'),ref:nativeRef({
          value: text.value,events:{
          onInput: (e: Event) => { text.value = (e.target as HTMLTextAreaElement).value }}})
        }),
        reactElement('div',{className:'ws-row',ref:nativeRef({ cssText:'justify-content:flex-end'})}, [
          reactElement('button',{
            type: 'button',
            className:'btn btn--sm btn--primary',
            disabled: !text.value.trim(),
            onClick: () => {
              if (!text.value.trim()) return
              const chosen = targets.find((x) => x.id === targetId.value)
              const {list} = addAnnotation(items.value, {
                targetId: targetId.value,
                targetLabel: chosen?.label || '',
                author: opts.author || 'Local',
                text: text.value,
                color: color.value
              })
              persist(list)
              text.value = ''
            }
          }, t('Add comment', 'Aggiungi commento', '添加评论'))
        ])
      ]),
      visible.length
        ? reactElement('div',{ref:nativeRef({cssText:'display:grid;gap:8px;max-height:38vh;overflow:auto'})}, visible.map((a) =>
          reactElement('div',{
            key: a.id,ref:nativeRef({
            cssText:`display:grid;gap:6px;padding:8px 10px;border-radius:10px;border:1px solid var(--border);border-inline-start:3px solid ${safeAnnotationColor(a.color) || COLORS[0]};opacity:${a.resolved ? '.72' : '1'}`})
          }, [
            reactElement('div',{ref:nativeRef({cssText:'display:flex;justify-content:space-between;gap:8px;align-items:center;font-size:12px'})}, [
              reactElement('b',null,targetName(a.targetId, a.targetLabel)),
              reactElement('small',null,`${a.author} · ${new Date(a.createdAt).toLocaleString()}`)
            ]),
            reactElement('div',{ref:nativeRef({cssText:'white-space:pre-wrap;font-size:13px'})}, a.text),
            reactElement('div',{className:'ws-row',ref:nativeRef({ cssText:'gap:6px'})}, [
              a.targetId && onLocate
                ? reactElement('button',{
                  type: 'button',
                  className:'btn btn--sm',
                  onClick: () => { closeDialog(dlg); onLocate(a.targetId) }
                }, t('Locate', 'Individua', '定位'))
                : null,
              reactElement('button',{
                type: 'button',
                className:'btn btn--sm',
                onClick: () => persist(toggleResolveAnnotation(items.value, a.id))
              }, a.resolved ? t('Reopen', 'Riapri', '重新打开') : t('Resolve', 'Risolvi', '标记已解决')),
              reactElement('button',{
                type: 'button',
                className:'btn btn--sm',
                onClick: () => persist(removeAnnotation(items.value, a.id)),ref:nativeRef({
                cssText:'color:var(--danger)'})
              }, t('Delete', 'Elimina', '删除'))
            ])
          ])
        ))
        : reactElement('p',{ref:nativeRef({cssText:'margin:4px 0;opacity:.75;font-size:13px'})}, t('No comments yet.', 'Nessun commento.', '暂无评论。'))
    ])
  })

  const destroy = () => {
    signal?.removeEventListener('abort', destroy)
    mountRoot(null, dlg)
    dlg.remove()
  }
  dlg.onclose = destroy
  signal?.addEventListener('abort', destroy, {once: true})
  document.body.append(dlg)
  mountRoot(reactElement(App,null), dlg)
  showDialog(dlg)
}

export function openViewsDialog(opts: {
  title: string
  t: Translate
  signal?: AbortSignal
  getView: () => {x: number, y: number, s: number}
  applyView: (v: {x: number, y: number, s: number}, targetId?: string) => void
  selectedTargetId?: string
  getViews: () => ToolViewBookmark[]
  setViews: (next: ToolViewBookmark[]) => void
}) {
  const {title, t, signal} = opts
  const dlg = document.createElement('dialog')
  dlg.className = 'ws-dialog'
  dlg.dataset.i18nSkip = ''

  const panelStore=createPanelStore()
  const views = panelStore.field<ToolViewBookmark[]>(normalizeSavedViews(opts.getViews()))
  const name = panelStore.field('')

  const persist = (next: ToolViewBookmark[]) => {
    views.value = next
    opts.setViews(next)
  }

  const App = panelStore.view(()=>
    reactElement('div',{ref:nativeRef({cssText:'display:grid;gap:12px;min-width:min(440px,92vw)'})}, [
      reactElement('header',{ref:nativeRef({cssText:'display:flex;align-items:center;justify-content:space-between;gap:8px'})}, [
        reactElement('b',null,title),
        reactElement('button',{
          type: 'button',
          className:'nk-close',
          'aria-label': t('Close', 'Chiudi', '关闭'),
          onClick: () => closeDialog(dlg)
        }, '×')
      ]),
      reactElement('div',{className:'ws-row',ref:nativeRef({ cssText:'gap:8px'})}, [
        reactElement('input',{
          type: 'text',
          placeholder: t('Bookmark name (e.g. Orders cluster)', 'Nome vista (es. Area ordini)', '视角书签名称（如：订单区域）'),
          'aria-label': t('Bookmark name', 'Nome vista', '视角名称'),ref:nativeRef({
          cssText:'flex:1',
          value: name.value,events:{
          onInput: (e: Event) => { name.value = (e.target as HTMLInputElement).value }}})
        }),
        reactElement('button',{
          type: 'button',
          className:'btn btn--sm btn--primary',
          disabled: !name.value.trim(),
          onClick: () => {
            if (!name.value.trim()) return
            const {list} = addViewBookmark(views.value, {
              name: name.value,
              view: opts.getView(),
              targetId: opts.selectedTargetId
            })
            persist(list)
            name.value = ''
          }
        }, t('Save current view', 'Salva vista attuale', '保存当前视角'))
      ]),
      views.value.length
        ? reactElement('div',{ref:nativeRef({cssText:'display:grid;gap:6px;max-height:36vh;overflow:auto'})}, views.value.map((v) =>
          reactElement('div',{
            key: v.id,
            className:'ws-row',ref:nativeRef({
            cssText:'justify-content:space-between;padding:8px 10px;border:1px solid var(--border);border-radius:10px'})
          }, [
            reactElement('div',{ref:nativeRef({cssText:'display:grid;gap:2px'})}, [
              reactElement('b',null,v.name),
              reactElement('small',null,`${Math.round(v.view.s * 100)}% · (${Math.round(v.view.x)}, ${Math.round(v.view.y)})`)
            ]),
            reactElement('div',{className:'ws-row',ref:nativeRef({ cssText:'gap:6px'})}, [
              reactElement('button',{
                type: 'button',
                className:'btn btn--sm btn--primary',
                onClick: () => {
                  opts.applyView({...v.view}, v.targetId)
                  closeDialog(dlg)
                }
              }, t('Jump', 'Vai', '跳转')),
              reactElement('button',{
                type: 'button',
                className:'btn btn--sm',
                onClick: () => persist(removeViewBookmark(views.value, v.id)),ref:nativeRef({
                cssText:'color:var(--danger)'})
              }, t('Delete', 'Elimina', '删除'))
            ])
          ])
        ))
        : reactElement('p',{ref:nativeRef({cssText:'margin:4px 0;opacity:.75;font-size:13px'})}, t('No saved views yet.', 'Nessuna vista salvata.', '暂无保存的视角。'))
    ])
  )

  const destroy = () => {
    signal?.removeEventListener('abort', destroy)
    mountRoot(null, dlg)
    dlg.remove()
  }
  dlg.onclose = destroy
  signal?.addEventListener('abort', destroy, {once: true})
  document.body.append(dlg)
  mountRoot(reactElement(App,null), dlg)
  showDialog(dlg)
}
