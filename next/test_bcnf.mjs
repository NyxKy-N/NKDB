import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import ts from 'typescript'

const code=readFileSync(new URL('./fd-worker.ts',import.meta.url),'utf8')
const js=ts.transpileModule(code,{
  compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}
}).outputText
const {analyze}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'))

// 1. Already in BCNF
{
  const r=analyze(['A','B','C'],'A → B, C',true,'A')
  assert.equal(r.normal,'BCNF')
  assert.deepEqual(r.keys,['A'])
  assert.equal(r.superkey,true)
  assert.equal(r.bcnf.alreadyBcnf,true)
  assert.equal(r.bcnf.steps.length,0)
  assert.equal(r.bcnf.relations.length,1)
  assert.deepEqual(r.bcnf.relations[0].attrs,['A','B','C'])
  assert.deepEqual(r.bcnf.relations[0].fds,['A → B, C'])
  assert.equal(r.bcnf.lossless,true)
  assert.equal(r.bcnf.preserved,true)
  assert.deepEqual(r.bcnf.lost,[])
  assert.equal(r.nf3.lossless,true)
  assert.equal(r.nf3.preserved,true)
}

// 2. 2NF violation (classic ENROLLMENT: partial dependencies SID -> SName, CID -> CTitle)
{
  const r=analyze(
    ['SID','CID','SName','CTitle','Grade'],
    'SID → SName\nCID → CTitle\nSID, CID → Grade',
    true,
    'SID, CID'
  )
  assert.equal(r.normal,'1NF')
  assert.deepEqual(r.keys,['SID, CID'])
  assert.equal(r.superkey,true)
  assert.equal(r.nf3.relations.length,3)
  assert.equal(r.nf3.lossless,true)
  assert.equal(r.nf3.preserved,true)
  assert.deepEqual(r.nf3.lost,[])
  assert.equal(r.bcnf.alreadyBcnf,false)
  assert.equal(r.bcnf.steps.length,2)
  assert.equal(r.bcnf.relations.length,3)
  assert.equal(r.bcnf.lossless,true)
  assert.equal(r.bcnf.preserved,true)
  assert.deepEqual(r.bcnf.lost,[])
  const bcnfSets=r.bcnf.relations.map(x=>x.attrs.slice().sort().join(',')).sort()
  assert.deepEqual(bcnfSets,['CID,CTitle','CID,Grade,SID','SID,SName'])
}

// 3. 3NF violation (transitive dependency: EmpID -> DeptID, DeptID -> DeptName)
{
  const r=analyze(
    ['EmpID','DeptID','DeptName'],
    'EmpID → DeptID\nDeptID → DeptName',
    true,
    'EmpID'
  )
  assert.equal(r.normal,'2NF')
  assert.deepEqual(r.keys,['EmpID'])
  assert.equal(r.nf3.lossless,true)
  assert.equal(r.nf3.preserved,true)
  assert.equal(r.bcnf.alreadyBcnf,false)
  assert.equal(r.bcnf.steps.length,1)
  assert.equal(r.bcnf.steps[0].lhs,'DeptID')
  assert.equal(r.bcnf.steps[0].rhs,'DeptName')
  assert.equal(r.bcnf.lossless,true)
  assert.equal(r.bcnf.preserved,true)
  assert.deepEqual(r.bcnf.lost,[])
  const relByKey=new Map(r.bcnf.relations.map(rel=>[rel.attrs.join(','),rel]))
  assert.deepEqual(relByKey.get('DeptID,DeptName')?.fds,['DeptID → DeptName'])
  assert.deepEqual(relByKey.get('EmpID,DeptID')?.fds,['EmpID → DeptID'])
}

// 4. Classic BCNF non-dependency-preserving example: AB -> C, C -> B
{
  const r=analyze(['A','B','C'],'A, B → C\nC → B',true,'A, C')
  assert.equal(r.normal,'3NF')
  assert.deepEqual(r.keys,['A, B','A, C'])
  assert.equal(r.superkey,true)
  // 3NF keeps (A, B, C): lossless and dependency-preserving
  assert.equal(r.nf3.relations.length,1)
  assert.equal(r.nf3.lossless,true)
  assert.equal(r.nf3.preserved,true)
  assert.deepEqual(r.nf3.lost,[])
  // BCNF splits on C -> B into (B, C) and (A, C): lossless=true, preserved=false, lost contains A, B → C
  assert.equal(r.bcnf.alreadyBcnf,false)
  assert.equal(r.bcnf.steps.length,1)
  assert.equal(r.bcnf.steps[0].violation,'C → B')
  assert.equal(r.bcnf.relations.length,2)
  assert.equal(r.bcnf.lossless,true)
  assert.equal(r.bcnf.preserved,false)
  assert.ok(r.bcnf.lost.includes('A, B → C'),`Expected lost to contain A, B → C, got ${JSON.stringify(r.bcnf.lost)}`)
  const bc=r.bcnf.relations.find(x=>x.attrs.join(',')==='B,C')
  const ac=r.bcnf.relations.find(x=>x.attrs.join(',')==='A,C')
  assert.ok(bc && ac)
  assert.deepEqual(bc.fds,['C → B'])
  assert.deepEqual(bc.keys,['C'])
  assert.deepEqual(ac.fds,[])
  assert.deepEqual(ac.keys,['A, C'])
}

// 5. Multi-step chain decomposition: A -> B, B -> C, C -> D on R(A,B,C,D,E)
{
  const r=analyze(['A','B','C','D','E'],'A → B\nB → C\nC → D',true,'A, E')
  assert.equal(r.normal,'1NF')
  assert.deepEqual(r.keys,['A, E'])
  assert.equal(r.bcnf.lossless,true)
  assert.equal(r.bcnf.preserved,true)
  assert.deepEqual(r.bcnf.lost,[])
  assert.equal(r.bcnf.relations.length,4)
  assert.ok(r.bcnf.steps.length>=3)
}

// 6. atomic = false -> normal === '?'
{
  const r=analyze(['A','B','C'],'A → B\nB → C',false,'A')
  assert.equal(r.normal,'?')
}

// 7. Budget overflow checks (>18 attributes, >4096 chars, and mid-run budget exhaustion)
{
  const seventeen=Array.from({length:17},(_,i)=>'A'+i)
  assert.equal(analyze(seventeen,'A0 → A1',true,'A0').keys.length,1)
  assert.throws(()=>analyze([...seventeen,'A17','A18'],'A0 → A1',true,'A0'),/budget/)
  assert.throws(()=>analyze(['A','B'],'A → B\n'+' '.repeat(4100),true,'A'),/budget/)
  assert.throws(()=>analyze(['A','B','C','D','E','F'],'A → B\nB → C\nC → D\nD → E',true,'A',50),/budget/)
}

// 8. Input guards & progress reporting
{
  assert.throws(()=>analyze(['A','B'],'A → X',true,'A'),/invalid/)
  assert.throws(()=>analyze(['A','B'],'A → B\nA → B',true,'A'),/duplicate/)
  assert.throws(()=>analyze(['A','B'],'A → A',true,'A'),/unknown/)
  const ticks=[]
  const r=analyze(['A','B','C','D'],'A, B → C\nC → D\nD → A',true,'A, B',8_000_000,p=>ticks.push(p))
  assert.ok(ticks.length>0 && ticks[0]===0)
  assert.equal(r.bcnf.lossless,true)
  assert.equal(r.nf3.lossless,true)
  assert.equal(r.nf3.preserved,true)
  // Independent invariant: in BCNF result, every projected FD LHS must be a superkey of its sub-relation
  for(const rel of r.bcnf.relations){
    for(const fd of rel.fds){
      const [lhs]=fd.split(' → ')
      const isSuper=rel.keyAttrs.some(k=>k.every(a=>lhs.split(', ').includes(a)))
      assert.ok(isSuper,`Projected FD ${fd} violates BCNF in (${rel.label})`)
    }
  }
}

console.log('PASS BCNF decomposition, FD projection, Chase lossless check, dependency preservation, atomicity & budget guards')
