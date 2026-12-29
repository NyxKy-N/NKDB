import {describe,expect,it} from 'vitest'
import {foreignKeyMapping,mergeForeignKey} from '../constraint-draft'
import {groupReferences,laneOffset} from '../noer-references'
import {beginTableRename,validationLinks,columnKey} from '../tr-validation-links'

describe('translatER decomposition validation',()=>{
  const dst={id:'d',name:'D',attrs:[{id:'one',name:'X'},{id:'two',name:'Y'}]}
  const fk={id:'key',columns:['A','B'],refTable:'D',refColumns:['X','Y']}
  const src={id:'s',name:'S',attrs:[{id:'a',name:'A'},{id:'b',name:'B'}],foreignKeys:[fk]}
  it('pins table and column references before a temporary duplicate or blank input',()=>{
    const owner={...src,attrs:['D','TEMP'].map(name=>({name,fk:true,_fk:{table:name,column:'X'}})),foreignKeys:[{...fk}]}
    const target={...dst}
    const update=beginTableRename([owner,target],target)
    update('')
    expect(owner.foreignKeys[0]).toMatchObject({refTable:'',refTableId:'d'})
    update('TEMP')
    update('FINAL')
    expect(owner.attrs[0]._fk).toMatchObject({table:'FINAL',tableId:'d'})
    expect(owner.attrs[1]._fk).toEqual({table:'TEMP',column:'X'})
    expect(owner.foreignKeys[0]).toMatchObject({refTable:'FINAL',refTableId:'d',refColumns:['X','Y']})
  })
  it('does not repoint stale IDs or ambiguous legacy targets on rename',()=>{
    const owner={...src,foreignKeys:[{...fk},{...fk,refTableId:'gone'},{...fk,refTableId:'d'}]}
    const target={...dst}
    beginTableRename([owner,target,{...target,id:'other'}],target)('FINAL')
    expect(owner.foreignKeys.map(r=>r.refTable)).toEqual(['D','D','FINAL'])
  })
  it('distinguishes qualified names and preserves legacy composite order',()=>{
    expect(columnKey('a.b','c')).not.toBe(columnKey('a','b.c'))
    const links=validationLinks([src,dst])
    expect([...links.get(src)!.outgoing.get(dst)!]).toEqual(dst.attrs)
    expect([...links.get(dst)!.incoming]).toEqual([src])
  })
  it('does not use a partial or stale composite as evidence for matching an ER table',()=>{
    for(const broken of [{refColumnIds:['one','gone']},{columnIds:['gone','b']},{refColumns:['X']},{refTableId:'gone'}]){
      const owner={...src,foreignKeys:[{...fk,...broken}]}
      const links=validationLinks([owner,dst])
      expect(links.get(owner)!.sources.size).toBe(0)
      expect(links.get(dst)!.incoming.size).toBe(0)
    }
  })
  it('respects IDs across equal names and rejects ambiguous legacy references',()=>{
    const other={...dst,id:'other'}
    const owner={...src,attrs:[{id:'fk',name:'Z',fk:true,_fk:{table:'D',column:'Y',tableId:'other',columnId:'two'}}]}
    const links=validationLinks([src,dst,other,owner])
    expect(links.get(src)!.outgoing.size).toBe(0)
    expect([...links.get(owner)!.outgoing.keys()]).toEqual([other])
    expect([...links.get(other)!.incoming]).toEqual([owner])
    expect(validationLinks([owner,dst]).get(owner)!.outgoing.size).toBe(0)
  })
})

describe('translatER foreign key editing',()=>{
  const src={id:'s',name:'SOURCE',attrs:[{id:'a',name:'A'},{id:'b',name:'B'}]}
  const dst={id:'t',name:'TARGET',attrs:[{id:'x',name:'X'},{id:'y',name:'Y'}]}
  const tables=[src,dst]
  const legacy={id:'fk',columns:['A'],refTable:'TARGET',refColumns:['X']}
  it('resolves unique legacy names and leaves ambiguous names unresolved',()=>{
    expect(foreignKeyMapping(tables,src,legacy)).toEqual({refTableId:'t',pairs:[{srcId:'a',dstId:'x'}]})
    expect(foreignKeyMapping([...tables,{...dst,id:'other'}],src,legacy).refTableId).toBe('')
    expect(foreignKeyMapping(tables,{...src,attrs:[...src.attrs,{id:'c',name:'A'}]},legacy).pairs[0].srcId).toBe('')
  })
  it('does not silently rebind stale IDs to new objects with the old name',()=>{
    expect(foreignKeyMapping(tables,src,{...legacy,refTableId:'old'}).refTableId).toBe('')
    expect(foreignKeyMapping(tables,src,{...legacy,columnIds:['old'],refColumnIds:['old']}).pairs)
      .toEqual([{srcId:'',dstId:''}])
  })
  it('retains explicit column order and incomplete trailing mappings',()=>{
    expect(foreignKeyMapping(tables,src,{...legacy,columnIds:['b'],refColumns:['old','old2'],refColumnIds:['y','x']}).pairs)
      .toEqual([{srcId:'b',dstId:'y'},{srcId:'',dstId:'x'}])
  })
  it('round-trips untouched settings and supports explicitly clearing the edited ones',()=>{
    const original={...legacy,name:'old_fk',onUpdate:'CASCADE',deferrable:true,initiallyDeferred:false,notValid:true,extension:'vendor'}
    expect(mergeForeignKey(original,{...legacy,deferrable:true})).toEqual({...legacy,deferrable:true,initiallyDeferred:false,notValid:true,extension:'vendor'})
    expect(mergeForeignKey(original,legacy)).toEqual({...legacy,notValid:true,extension:'vendor'})
    expect(original.name).toBe('old_fk')
  })
})

describe('noER reference lanes',()=>{
  it('separates delimiter collisions, self-links and opposite arrows while skipping missing endpoints',()=>{
    const collections=new Map(['a','b|c','a|b','c'].map(id=>[id,true]))
    const refs=[{cid:'a',target:'b|c'},{cid:'a|b',target:'c'},{cid:'b|c',target:'a'},{cid:'a',target:'a'},{cid:'a',target:'gone'}]
    const groups=[...groupReferences(refs,collections)]
    expect(groups).toEqual([[refs[0],refs[2]],[refs[1]],[refs[3]]])
    expect(laneOffset(groups[0],0)).not.toBe(-laneOffset(groups[0],1))
    expect(laneOffset(groups[1],0)).toBe(0)
  })
  it('preserves insertion order and all parallel edges of a dense model',()=>{
    const collections=new Map(Array.from({length:128},(_,i)=>[String(i),true]))
    const refs=Array.from({length:768},(_,i)=>({cid:String(i%128),target:String((i+1)%128),fid:i}))
    const groups=[...groupReferences(refs,collections)]
    expect(groups).toHaveLength(128)
    groups.forEach((list,k)=>{
      expect(list.map(r=>r.fid)).toEqual([k,k+128,k+256,k+384,k+512,k+640])
      expect(new Set(list.map((_,i)=>laneOffset(list,i))).size).toBe(6)
    })
  })
})
