import {compile} from '@vue/compiler-dom'
import {readFileSync,writeFileSync} from 'node:fs'

export function mountViews(out,exam){
  const modules=new Map()
  const names=['er','ra','noer','translater']
  for(const name of names){
    const file=new URL('./layouts/'+name+(exam?'.exam':'')+'.html',import.meta.url)
    const html=readFileSync(file,'utf8')
    const {code}=compile(html,{mode:'module',prefixIdentifiers:true,hoistStatic:true})
    modules.set('virtual:layout-'+name,code)
  }
  // The Docker server toggles this capability on its own origin only.
  writeFileSync(out+'/assets/js/studio.js',`(() => {
    const dockerDAV = false; // Docker capability
    WS.mountStudio(dockerDAV)
  })();`)
  modules.set('virtual:layouts',names.map(n=>`import {render as ${n}} from 'virtual:layout-${n}'`).join('\n')+
    `\n export default {${names.join(',')}}`)
  return {
    name:'nkdb-layouts',
    resolveId(id){if(modules.has(id))return '\0'+id},
    load(id){if(id.startsWith('\0virtual:layout'))return modules.get(id.slice(1))}
  }
}
