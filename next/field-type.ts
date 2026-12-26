export function guessType(name:string) {
  const raw=String(name||'').trim()
  const tokens:string[]=raw.replace(/([A-Z]+)([A-Z][a-z])/g,'$1 $2').replace(/([a-z])([A-Z])/g,'$1 $2')
    .toLowerCase().match(/[a-zà-ÿ]+|[\u3400-\u9fff]+/gu)||[]
  const last=tokens.at(-1)||''
  const first=tokens[0]||''
  const text='VARCHAR(255)'
  if(/^(name|title|code|text|desc|description|note|comment|content|summary|label|type|status|address|city|street|group|kind|category|email|phone|url|path|by|nome|cognome|titolo|codice|descrizione|stato|indirizzo|telefono)$/.test(last)||/(姓名|名称|名|标题|编码|代码|描述|状态|地址|邮箱|电话|手机|创建人|更新人)$/.test(last))return text
  if(/^(phone|telephone|telefono|mobile|postal)$/.test(first)&&last==='number')return text
  if(last==='uuid'||last==='guid')return 'UUID'
  if(/^(bytes|bigint|epoch|millis|snowflake)$/.test(last)||last==='id'&&tokens.includes('snowflake'))return 'BIGINT'
  if(last==='id'||/(编号|标识符)$/.test(last))return 'INT'
  if(/^(timestamp|at|created|updated|datetime|createdat|updatedat)$/.test(last)||/(时间戳|时间)$/.test(last))return 'TIMESTAMP'
  if(first==='is'&&last==='on')return 'BOOLEAN'
  if(/^(date|birth|day|on|data|nascita|giorno|birthdate)$/.test(last)||first==='data'&&/^(creazione|aggiornamento|scadenza|inizio|fine|ordine|consegna|registrazione)$/.test(last)||/(日期|生日)$/.test(last))return 'DATE'
  if(/^(is|has|can|should)$/.test(first)||/^(flag|active|enabled|deleted|valid|available|attivo|abilitato)$/.test(last)||/^是否/.test(last))return 'BOOLEAN'
  if(/^(price|amount|cost|salary|balance|rate|total|fee|grade|weight|prezzo|importo|costo|saldo|totale)$/.test(last)||/(价格|金额|余额|费用|单价|利率)$/.test(last))return 'DECIMAL(10,2)'
  if(/^(count|qty|quantity|num|number|age|year|credits|rank|index|port|size|level|order|seq|duration|limit|stock|seats|floors|version|score|quantità|quantita|numero|anno|età)$/.test(last)||/(数量|次数|年龄|年份)$/.test(last))return 'INT'
  return text
}
export function inferType(name:string, type?:string) {
  if (type?.trim() && type.trim().toUpperCase() !== 'AUTO') return type;
  return guessType(name);
}
