declare module 'virtual:layouts' {
  interface Layout {
    t:(en:string,it:string,zh:string)=>string
    SharedTools:import('react').ComponentType<{active:string}>
    isFull:boolean
    invoke:(name:import('./editor-layout').LayoutButton)=>void
    input:(event:{nativeEvent:Event})=>void
    doubleClick:(event:import('react').MouseEvent)=>void
    command:(event:import('react').MouseEvent)=>void
    capture:(name:string,el:Element|null)=>void
    toggleSource:(event:import('react').MouseEvent<HTMLButtonElement>)=>void
  }
  const layouts: Record<string,(props:Layout)=>import('react').ReactNode>
  export default layouts
}
