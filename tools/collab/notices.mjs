import {readFileSync,writeFileSync} from 'node:fs'

const output=new URL('../../assets/js/sync.min.js.LEGAL.txt',import.meta.url)
const bound=readFileSync(output,'utf8').trimEnd().replace(/[ \t]+$/gm,'')
const license=readFileSync(new URL('./node_modules/fflate/LICENSE',import.meta.url),'utf8').trim()
writeFileSync(output,bound+'\n\nfflate\n'+license+'\n')
