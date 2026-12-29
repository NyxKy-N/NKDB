// The workspace and lazily loaded editors have separate module graphs.
// Only the matching screen host may mount its layout.
const render=Symbol.for('nkdb.editor.layout')
import type {Delivery,Destination} from './editor-transfer'
export type ToolTransfer={
  send:(to:Destination,read:()=>unknown)=>void
  receive:(handle:(delivery:Delivery)=>void,signal:AbortSignal)=>void
}
type Services=typeof import('./screens').sharedTools&{
  language:(update:()=>void,signal:AbortSignal)=>void
  transfer:ToolTransfer
  nkInspector:typeof import('./inspector').nkInspector
  nkCommands:typeof import('./commands').nkCommands
  nkChipAction:typeof import('./commands').chipAction
}
export type LayoutActions=Partial<Record<
  'viewButton'|'ddlButton'|'diagramImportBtn'|'codeExportBtn'|'lab'|'exportSvgBtn'|'exportPngBtn'|
  'commentsBtn'|'trUndo'|'trRedo'|'trOutToggle'|'dialect',()=>void>> & {
    command?:(target:Element)=>void
    click?:(event:MouseEvent)=>void
    input?:(event:Event)=>void
    doubleClick?:(event:MouseEvent)=>void
  }
export type LayoutButton=Exclude<keyof LayoutActions,'command'|'click'|'input'|'doubleClick'>
type Binding={key:string,services:Services,layout:(host:HTMLElement,key:string,full:boolean,actions:LayoutActions)=>Record<string,Element>}
type Host=HTMLElement&{[render]?:Binding}

// Keep click, keyboard and model-driven panel changes on the same state.
export function setEditorTab(tab:HTMLElement,selected:boolean){
  tab.classList.toggle('active',selected)
  if(tab.getAttribute('aria-selected')!==String(selected))tab.setAttribute('aria-selected',String(selected))
  if(tab.tabIndex!==(selected?0:-1))tab.tabIndex=selected?0:-1
}

export function provideLayout(host:Host,key:string,layout:Binding['layout'],services:Services){
  Object.defineProperty(host,render,{value:{key,layout,services}})
}

export function editorLayout<Refs extends Record<string,Element>>(host:Host,key:string,full:boolean,actions:LayoutActions={}){
  const binding=host[render]
  if(!binding||binding.key!==key)throw Error('Missing layout for '+key)
  return binding.layout(host,key,full,actions) as Refs
}

// Separate production bundles share a single host binding. Controllers use
// their own model types at this boundary, without registering global handlers.
export function editorServices<S extends Partial<Record<keyof Services,unknown>>>(host:Host,key:string){
  const binding=host[render]
  if(!binding||binding.key!==key)throw Error('Missing services for '+key)
  return binding.services as unknown as S
}
