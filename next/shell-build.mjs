import {parse} from '@vue/compiler-dom'
import {readFileSync,writeFileSync} from 'node:fs'
import {transformWithEsbuild} from 'vite'

// Use the same entry order as the standalone site, after the Exam pass and
// native migration guards. Leave the visual markup and external config intact.
export async function packShell(out){
  const entry=out+'/index.html'
  const html=readFileSync(entry,'utf8')
  const child=(root,name)=>root.children.find(el=>el.tag===name)
  const body=child(child(parse(html),'html'),'body')
  const scripts=body.children.filter(el=>el.tag==='script')
  const names=scripts.map(el=>el.props.find(p=>p.name==='src')?.value?.content)
  const expected=['version','core','i18n-dict','i18n','live','workspace','router','app','site-update']
  if(names.length!==expected.length||expected.some((key,i)=>names[i]!=='assets/js/'+key+'.js'))
    throw Error('Review shell dependency order before packaging')
  const parts=await Promise.all(names.map(async name=>{
    const code=readFileSync(out+'/'+name,'utf8')
    return name.endsWith('i18n-dict.js')?(await transformWithEsbuild(code,name,{loader:'js',minifyWhitespace:true})).code:code
  }))
  writeFileSync(out+'/assets/js/shell.js',parts.join('\n;\n'))
  let result=html
  for(const node of [...scripts].reverse()){
    const tag=node===scripts[0]?'<script src="assets/js/shell.js"></script>':''
    result=result.slice(0,node.loc.start.offset)+tag+result.slice(node.loc.end.offset)
  }
  writeFileSync(entry,result)
}
