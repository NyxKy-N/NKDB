import {describe,expect,it} from 'vitest'
import {archiveWarning,legacyCopy} from '../archive-compatibility'
import {assembleProjectFromFiles,canonicalJson,splitProjectToFiles} from '../canonical-json'

const en=(text:string)=>text
const data={
  er:{view:{x:20.512,y:32.83,s:.055},model:{
    entities:[{id:'z',attributes:[{id:'p',children:[{id:'a',type:'VARCHAR(100)',derived:{sources:['key']}}]}]},{id:'a'}],
    relationships:[{id:'r',attributes:[{id:'key',type:'int'}],participants:[{entityId:'a'},{entityId:'z'}]}],
    isas:[{id:'i',parentId:'a',childIds:['z'],strategy:'single-table'}]}},
  lintConfig:{rules:{a:true}},
  notes:[{id:'n',text:'È 中文'}]
}
const original={format:'deepDB/2' as const,name:'Sample',data,database:'YWJj',
  history:Array.from({length:31},(_,i)=>({at:300-i,pinned:i===30,obj:{data,database:'REVG'}}))}

describe('4.x file compatibility',()=>{
  it('detects 4.0.x limits without false positives for plain archives',()=>{
    expect(archiveWarning({data:{er:{model:{entities:[{attributes:[{max:'N'}]}]}}}},en)).toBe('')
    const batch={format:'deepDB/batch',projects:[{data:{}},original]}
    const warning=archiveWarning(batch,en)
    for(const text of ['4.0.x','4.5','lint settings','over 30 versions','pinned versions','advanced ER'])expect(warning).toContain(text)
    expect(archiveWarning(batch,(_,it)=>it)).toContain('Conserva')
    expect(archiveWarning(batch,(_,__,zh)=>zh)).toContain('保留原文件')
    expect(archiveWarning({data:{},history:[{obj:{data:{lintConfig:{}}}}]},en)).toContain('lint settings')
  })
  it('creates a separate 4.0.x projection while preserving models, attachments and original history',()=>{
    const before=structuredClone(original)
    const copy=legacyCopy(original)
    expect(copy).toEqual({...original,name:'Sample (4.0.x)',data:{er:data.er,notes:data.notes},
      history:original.history.slice(0,30).map(row=>({...row,obj:{data:{er:data.er,notes:data.notes},database:'REVG'}}))})
    expect(original).toEqual(before)
  })
  it('round-trips model order, fractional coordinates and history in portable Git exports',()=>{
    const options={sortById:false,roundCoords:false}
    expect(JSON.parse(canonicalJson(original,options))).toEqual(original)
    const files=splitProjectToFiles(original,options)
    expect(assembleProjectFromFiles(files)).toEqual(original)
    delete files['er/model.json']
    expect(()=>assembleProjectFromFiles(files)).toThrow('Incomplete')
  })
  it('rejects broken attachments, history and unrecognized JSON instead of discarding content',()=>{
    const files=splitProjectToFiles(original)
    for(const item of [{database:{value:'broken'}},{history:'bad'}]){
      const meta=JSON.parse(files['project.json'])
      expect(()=>assembleProjectFromFiles({...files,'project.json':JSON.stringify({...meta,...item})})).toThrow()
    }
    expect(()=>assembleProjectFromFiles({...files,'future.json':'{}'})).toThrow('Unsupported')
  })
})
