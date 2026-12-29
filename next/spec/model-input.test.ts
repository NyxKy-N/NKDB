import {describe,it,expect} from 'vitest'
import {algebraInput,documentInput} from '../../packages/core/model-input'

const kinds={relation:{arity:0},union:{arity:2},project:{arity:1},slot:{arity:0}}
describe('editor import before normalization',()=>{
  it('accepts a legacy partial operator and preserves unknown data',()=>{
    const raw={root:{kind:'union',children:[null,{kind:'relation',meta:'extension'}]}}
    expect(algebraInput(raw,kinds)).toBe(raw)
  })
  it('rejects invalid trees before a normalizer discards operands',()=>{
    const leaf={id:'a',kind:'relation'}
    for(const root of [null,[],{kind:'unknown'},{kind:'project',children:[leaf,leaf]},
        {kind:'union',children:[leaf,{...leaf}]},{...leaf,children:[null]},{kind:'toString'}])
      expect(()=>algebraInput({root},kinds)).toThrow()
    let node:unknown=leaf
    for(let i=0;i<41;i++)node={kind:'project',children:[node]}
    expect(()=>algebraInput({root:node},kinds)).toThrow()
  })
  it('accepts references to later collections and legacy missing IDs',()=>{
    const model={collections:[{fields:[{ref:'b'}]},{id:'b',fields:[]}]}
    expect(documentInput(model)).toBe(model)
    expect(model.collections[0]).not.toHaveProperty('id')
  })
  it('rejects invalid collection data without changing caller objects',()=>{
    const row={id:'a',fields:[]}
    for(const collections of [[row,row],[row,null],[{fields:[null]}],[{fields:[{ref:'missing'}]}],
       [{fields:[{id:'one',children:[{id:'one'}]}]}],[{fields:{}}],[{x:'invalid'}]]){
      const before=structuredClone(collections)
      expect(()=>documentInput({collections})).toThrow()
      expect(collections).toEqual(before)
    }
  })
})
