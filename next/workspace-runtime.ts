// The bootstrap workspace IIFE runs before next.js, including when a
// static installation is offline. Never import React into that bundle.
type WorkspaceUI=typeof import('./react-ui')
export function workspaceUI(){
  return (window as Window&{nkUI?:WorkspaceUI}).nkUI
}

// An in-flight save can complete after the workspace was remounted. Keep
// its storage promise intact but retire all UI ownership synchronously.
export function singleOwner(){
  let current:AbortController|undefined
  return ()=>{
    current?.abort()
    const active=current=new AbortController()
    return {signal:active.signal,dispose:()=>active.abort()}
  }
}
