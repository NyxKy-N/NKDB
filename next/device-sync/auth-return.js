// Runs before the router and before loading resources that might see the query.
(()=>{
 const u=new URL(location.href),q=u.searchParams
 const fragment=new URLSearchParams(u.hash.slice(1))
 if(!q.has('code')&&!q.has('error')&&!fragment.has('error')&&!fragment.has('access_token'))return
 let pending
 try{pending=JSON.parse(localStorage.getItem('nkdb:oauth:pending'))}catch{}
 if(!pending&&!fragment.has('access_token')){history.replaceState(null,'',u.pathname+'#/login');return}
 if(pending?.until>Date.now()){
   try{if(sessionStorage.getItem('nkdb:oauth:pending:owner')!==pending.id)pending=null}catch{pending=null}
 }
 const target=pending?.target==='devices'?'devices':'account'
 const valid=pending&&pending.redirect===u.origin+u.pathname&&pending.until>Date.now()&&q.getAll('code').length===1&&!q.has('error')
 const code=valid?q.get('code'):null
 history.replaceState(null,'',u.pathname+'#/login')
 if(pending)window.nkPublicReturn=()=>{delete window.nkPublicReturn;return {code,target,id:pending.id}}
})()
