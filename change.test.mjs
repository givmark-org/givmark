import test from 'node:test'
import {strict as assert} from 'node:assert'
import {readFileSync as read} from 'node:fs'
import {verify,verdict} from './verify-change.mjs'
const item={id:'R15',expected:'refer'}
test('classify direction, variance and uncertainty separately',()=>{
  for(const [states,outcome] of [
    [['refer','refer','queue','queue'],'Regression'],
    [['queue','queue','refer','refer'],'Improvement'],
    [['hold','hold','queue','queue'],'Changed mismatch'],
    [['hold','refer','queue','queue'],'Unstable'],
    [['refer','refer','queue','refer'],'Unstable'],
    [['hold','hold','hold','hold'],'Retained difference'],
    [['refer','refer','refer','refer'],'Retained match'],
    [['multiple','refer','queue','queue'],'Incomplete'],
    [['refer','refer','missing','queue'],'Incomplete']
  ])assert.equal(verdict(item,states),outcome)
  assert.equal(verdict({...item,id:'R07'},['refer','refer','queue','queue']),'Disputed')
})
test('reject edited event, swapped ID, wrong program, missing run or cost change',()=>{
  const rec=JSON.parse(read(process.env.RECORDING,'utf8'))
  const verified=verify(rec)
  if(rec.protocol==='actions only'){
    assert.ok(verified.summary.every(s=>s.agreement===null))
    for(const edit of [u=>u.request='wrong',u=>u.provider='unknown',u=>u.cost=0.1]){
      const altered=structuredClone(rec)
      edit(altered.runs[0].usage[0])
      assert.throws(()=>verify(altered))
    }
  }
  for(const edit of [r=>r.runs[0].events[0].bytes+=' ',r=>r.runs[0].output=r.runs[0].output.replace('R01','R02'),
    r=>r.runs[2].program=r.runs[0].program,r=>r.runs.pop(),r=>r.apiCharge+=1]){
    const altered=structuredClone(rec)
    edit(altered)
    assert.throws(()=>verify(altered))
  }
})
