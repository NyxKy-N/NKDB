import type {Translate} from './projects'

export function checkSummary(items:readonly {level:string}[],t:Translate){
  let errors=0,warnings=0,suggestions=0,info=0
  for(const item of items){
    if(item.level==='err')errors++
    else if(item.level==='warn')warnings++
    else if(item.level==='suggestion')suggestions++
    else info++
  }
  const problems=errors+warnings
  const label=[
    t('Problems','Problemi','问题')+' '+problems,
    suggestions&&t('Suggestions','Suggerimenti','建议')+' '+suggestions,
    info&&t('Info','Informazioni','提示')+' '+info
  ].filter(Boolean).join(' · ')
  const detail=t('Errors','Errori','错误')+' '+errors+' · '+t('Warnings','Avvisi','警告')+' '+warnings
  return {problems,label,detail,total:t('Total','Totale','总计')+' '+items.length}
}
