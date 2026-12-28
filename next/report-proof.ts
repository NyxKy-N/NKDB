import type {Translate} from './projects'

// The article remains the only copy of the user's document. Measure its
// fragments after pagination, never during a page turn or inside the export.
export function printProof(stage:HTMLElement,nav:HTMLElement,t:Translate,go:(page:number)=>void){
  const sections=document.createElement('select')
  const film=document.createElement('div')
  const format=document.createElement('span')
  sections.setAttribute('aria-label',t('Chapter','Capitolo','章节'))
  film.className='proof-film'
  nav.append(format,sections,film)
  const sheetLabel=t('Page','Pagina','第')
  sections.onchange=()=>{
    const choice=sections.selectedOptions[0]
    const heading=stage.querySelectorAll('h2')[sections.selectedIndex-1]
    go(Number(choice.dataset.page??0))
    // Several headings may be on the same sheet. Keep the requested
    // section selected and bring its vertical position into view.
    choice.selected=true
    const box=(heading??stage).getBoundingClientRect()
    if(box.top<100||box.bottom>innerHeight)
      window.scrollBy({top:box.top-128,behavior:'instant'})
  }
  let active:HTMLButtonElement|undefined
  const targets=new Map<Element,number>()
  function fit(){
    const large=stage.dataset.stock==='A3'
    const wide=stage.dataset.orientation==='landscape'
    const [w,h]=large?[297,420]:[210,297]
    const [x,y]=wide?[h,w]:[w,h]
    const zoom=Math.min(1,Math.max(1,nav.clientWidth-4)/(x*96/25.4))
    const label=t('Estimate','Stima','预估')+' · '+stage.dataset.stock+' · '+x+' × '+y+' mm · '+Math.round(zoom*100)+'%'
    if(format.textContent!==label)format.textContent=label
    stage.parentElement!.style.setProperty('--sheet-width',x+'mm')
    stage.parentElement!.style.setProperty('--sheet-height',y+'mm')
    stage.parentElement!.style.setProperty('--sheet-scale',String(zoom))
  }
  function select(index:number){
    const button=film.children[index] as HTMLButtonElement|undefined
    if(!button||active===button)return
    active?.removeAttribute('aria-current')
    active=button
    button.setAttribute('aria-current','page')
    const left=button.offsetLeft,right=left+button.offsetWidth
    if(left<film.scrollLeft||right>film.scrollLeft+film.clientWidth)
      film.scrollLeft=left-(film.clientWidth-button.offsetWidth)/2
    for(const option of sections.options){
      if(Number(option.dataset.page??0)>index||index===0&&option.index>0)break
      option.selected=true
    }
  }
  function layout(count:number,index:number,stride:number){
    const bounds=stage.getBoundingClientRect()
    const scale=bounds.width/stage.clientWidth
    const ratio=bounds.height/bounds.width
    const sheets=Array.from({length:count},()=>({lines:'',titles:[] as string[]}))
    const choices=[new Option(t('Cover','Copertina','封面'),'0')]
    targets.clear()
    // Fragment rectangles include line wrapping and tables split across
    // columns. Only tiny, non-interactive SVG paths go into the thumbnails.
    for(const item of stage.querySelectorAll(':scope > :is(h1,h2,h3,p,pre,nav,.ws-table,svg,img,ul,ol,section,div)')){
      const heading=item.matches('h1,h2,h3')
      for(const rect of item.getClientRects()){
        const offset=(rect.left-bounds.left)/scale+stage.scrollLeft
        const n=Math.max(0,Math.min(count-1,Math.floor((offset+.5)/stride)))
        if(item.matches('h2')&&!targets.has(item)){
          targets.set(item,n)
          const title=item.textContent??''
          sheets[n].titles.push(title)
          const choice=new Option(title+' · '+(n+1),String(choices.length))
          choice.dataset.page=String(n)
          choices.push(choice)
        }
        const y=Math.round(100*(rect.top-bounds.top)/bounds.width)
        const height=Math.max(1,Math.round(rect.height*100/bounds.width))
        const x=Math.round(100*(offset-n*stride)/stride)
        const w=Math.min(heading?60:88,Math.round(rect.width*100/bounds.width))
        if(heading||item.matches('svg,img'))sheets[n].lines+='M'+x+' '+y+'h'+w+'v'+height+'h-'+w+'Z'
        else for(let j=0;j<height;j+=3)sheets[n].lines+='M'+x+' '+(y+j)+'h'+w+'v1h-'+w+'Z'
      }
    }
    const focused=film.contains(document.activeElement)
    const previous=Array.from(film.children)
    if(previous.length===count&&sheets.every((sheet,i)=>previous[i].querySelector('path')?.getAttribute('d')===sheet.lines)&&
      sections.length===choices.length&&choices.every((option,i)=>option.text===sections.options[i].text)&&
      previous[0]?.querySelector('svg')?.getAttribute('viewBox')==='0 0 100 '+(ratio*100)){
      select(index)
      return
    }
    sections.replaceChildren(...choices)
    sections.disabled=choices.length===1
    film.replaceChildren(...sheets.map((sheet,n)=>{
      const button=document.createElement('button')
      button.type='button'
      button.setAttribute('aria-controls','paperBody')
      button.title=[sheetLabel+' '+(n+1)+t('','',' 页'),...sheet.titles].join(' · ')
      button.setAttribute('aria-label',button.title)
      button.onclick=()=>go(n)
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
      svg.setAttribute('aria-hidden','true')
      svg.setAttribute('viewBox','0 0 100 '+(ratio*100))
      const path=document.createElementNS(svg.namespaceURI!,'path')
      path.setAttribute('d',sheet.lines)
      svg.append(path)
      button.append(svg,String(n+1))
      return button
    }))
    active=undefined
    select(index)
    if(focused)film.querySelector<HTMLButtonElement>('button[aria-current]')?.focus({preventScroll:true})
  }
  return {fit,select,layout,targets}
}
