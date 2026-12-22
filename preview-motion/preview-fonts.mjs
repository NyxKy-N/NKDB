// Standalone preview serves only this folder. Packaged editions share ../css/fonts.css.
import {readFileSync,writeFileSync} from 'node:fs'
const css=readFileSync(new URL('../assets/css/home-alt.css',import.meta.url),'utf8')
const fonts=css.match(/@font-face\s*\{[^}]*\}/g)
if(!fonts?.length)throw Error('Missing shared UI fonts')
writeFileSync(new URL('fonts.css',import.meta.url), fonts.join('\n'))
