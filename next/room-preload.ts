// Valid invitations always enter via ER, including a return to another
// room tool. Fetch before dictionary evaluation, without opening transport
// or executing editor code ahead of the migration barrier.
if(!(window as Window&{nkPhone?:boolean}).nkPhone&&
    /^#\/tools\/(?:translater|noer|ra)\?join=[a-f0-9]{32}\.[a-f0-9]{32}$/.test(location.hash)){
  for(const name of ['next','minimap','er','sync.min']){
    const hint=document.createElement('link')
    hint.rel='preload'
    hint.as='script'
    if(name==='next')hint.fetchPriority='high'
    hint.href='assets/js/'+name+'.js'
    document.head.appendChild(hint)
  }
}
