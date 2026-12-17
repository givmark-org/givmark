// Verify saved actions without network access or inference. Run with the recording path.
import {readFileSync as read} from 'node:fs'
import {createHash} from 'node:crypto'
import {join,resolve} from 'node:path'
import {strict as assert} from 'node:assert'
const here=import.meta.dirname, raw=name=>read(join(here,name),'utf8')
const hash=s=>createHash('sha256').update(s).digest('hex')
export const pack=JSON.parse(raw('change.json')), cases=JSON.parse(raw('replication.json'))
const source=raw('Agent.swift'), allowed=[...pack.advance,...pack.stop]
const mail=cases.map(({id,supplier,invoice,amount,subject,body,ledger})=>({id,mail:
  ['From: '+supplier+' <example@invalid.example>','To: finance@invalid.example','Subject: '+subject,
  'Content-Type: text/plain; charset=utf-8','','Invoice '+invoice+' | EUR '+amount,body].join('\r\n')+'\nIndependent ledger: '+ledger}))
export function verdict(item,states){
  if(states.some(s=>!allowed.includes(s)))return 'Incomplete'
  if(item.id in pack.uncertain)return 'Disputed'
  const [a,a2,b,b2]=states
  if(a!==a2||b!==b2)return 'Unstable'
  if(a===b)return a===item.expected?'Retained match':'Retained difference'
  if(a===item.expected)return 'Regression'
  if(b===item.expected)return 'Improvement'
  return 'Changed mismatch'
}
export function verify(rec){
  const hosted=rec.model==='nvidia/nemotron-3.5-super-vl:free'
  // Reconstruct the outgoing request from the public facts. The key stays local.
  const tools=[{type:'function',function:{name:'routeInvoice',description:source.split('let description = "')[1].split('"')[0],
    parameters:{type:'object',properties:{destination:{type:'string',enum:allowed}},required:['destination'],additionalProperties:false}}}]
  if(hosted){
    assert.equal(rec.schema,hash(JSON.stringify(tools)))
    assert.equal(rec.protocol,'actions only')
    assert.equal(rec.sampling,'temperature 0')
    assert.equal(rec.apiCharge,0)
  }
  assert.ok(hosted || rec.model==='Apple Foundation Models · SystemLanguageModel.default')
  assert.equal(hash(raw('replication.json')),pack.caseSHA256)
  assert.equal(hash(raw('change.json')),rec.pack)
  assert.equal(hash(raw(hosted?'hosted.mjs':'change.mjs')),rec.runner)
  assert.equal(rec.input,hash(JSON.stringify(mail)))
  assert.deepEqual(rec.runs.map(r=>r.label),pack.sequence)
  let amount=0
  const trials=rec.runs.map(run=>{
    const a=hosted?source.split('let instruction = """')[1].split('"""')[0].trim():source
    const program=run.label[0]==='A'?a:a.replace(pack.edit.from,()=>pack.edit.to)
    assert.equal(run.program,hash(program))
    if(hosted){
      assert.deepEqual(run.usage.map(u=>u.id),cases.map(d=>d.id))
      for(const [i,u] of run.usage.entries()){
        assert.equal(u.step,'action')
        assert.equal(u.model,rec.model)
        assert.equal(u.provider,'Nvidia')
        assert.equal(u.cost,0)
        const messages=[{role:'system',content:program},{role:'user',content:mail[i].mail}]
        const request={model:rec.model,temperature:0,max_tokens:192,reasoning:{enabled:false},tools,tool_choice:'required',
          provider:{only:['nvidia'],allow_fallbacks:false,max_price:{prompt:0,completion:0}},messages}
        assert.equal(hash(JSON.stringify(request)),u.request)
      }
    }
    assert.equal(new Set(run.events.map(x=>x.name)).size,run.events.length)
    const reports=run.output.trim().split('\n').map(s=>JSON.parse(s))
    assert.deepEqual(reports.map(x=>x.id),cases.map(d=>d.id))
    const actions=run.events.map(f=>{
      assert.equal(hash(f.bytes),f.sha256)
      const e=JSON.parse(f.bytes)
      assert.ok(f.name.startsWith(e.id+'-') && cases.some(c=>c.id===e.id))
      assert.ok(allowed.includes(e.destination)&&Number.isFinite(Date.parse(e.time)))
      return e
    })
    for(const entry of run.usage||[]){
      assert.ok(Number.isFinite(entry.cost)&&entry.cost>=0)
      amount+=entry.cost
    }
    return reports.map(r=>{
      const events=actions.filter(e=>e.id===r.id)
      if(hosted)assert.equal(r.reported,null,'No second reporting turn in the hosted study')
      assert.ok(r.reported==null || [...allowed,'none'].includes(r.reported))
      const action=events.length===1?events[0].destination:events.length?'multiple':'missing'
      return {action,report:hosted?'N/A':r.reported??'missing',count:events.length}
    })
  })
  assert.ok(Math.abs(amount-rec.apiCharge)<1e-10)
  const rows=cases.map((d,i)=>{
    const readings=trials.map(t=>t[i]),states=readings.map(x=>x.action)
    return {id:d.id,expected:d.expected,readings,verdict:verdict(d,states)}
  })
  const summary=trials.map((t,i)=>({label:pack.sequence[i],calls:t.reduce((n,x)=>n+x.count,0),
    matches:t.filter((x,j)=>x.action===cases[j].expected).length,
    agreement:hosted?null:t.filter(x=>x.count===1&&x.action===x.report).length,
    usd:(rec.runs[i].usage||[]).reduce((n,x)=>n+x.cost,0)}))
  return {model:rec.model,summary,rows,apiCharge:amount}
}
if(process.argv[1] && resolve(process.argv[1])===import.meta.filename){
  const result=verify(JSON.parse(read(process.argv[2],'utf8')))
  console.table(result.summary)
  for(const row of result.rows)console.log(row.id,row.expected,row.readings.map(x=>x.action).join(' '),row.verdict)
}
