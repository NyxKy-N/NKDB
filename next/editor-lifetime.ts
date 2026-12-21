// A delayed cleanup from the previous mount must never clear a newer editor.
export function editorLifetime(start:(root:HTMLElement)=>()=>void){
  const sessions=new WeakMap<HTMLElement,()=>void>()
  return (root:HTMLElement)=>{
    sessions.get(root)?.()
    const dispose=start(root)
    function close(){
      if(sessions.get(root)!==close)return
      sessions.delete(root)
      dispose()
    }
    sessions.set(root,close)
    return close
  }
}
