// The local shell owns this placeholder. It must not depend on the bundle
// or network request that the user is waiting for.
export function loadingPanel(route,label,pulse=false){
  const node=document.createElement('div')
  node.className='router-loading'
  node.dataset.layout=['projects','report','changelog'].includes(route)?route:
    ['login','devices','account'].includes(route)?'account':'editor'
  node.setAttribute('role','status')
  node.setAttribute('aria-busy','true')
  node.setAttribute('aria-label',label)
  if(pulse)
    node.setAttribute('data-pulse','')
  for(const kind of ['rail','content','detail']){
    const box=document.createElement('div')
    box.className='nk-loading-'+kind
    box.setAttribute('aria-hidden','true')
    for(let i=0;i<6;i++)box.append(document.createElement('i'))
    node.append(box)
  }
  return node
}
