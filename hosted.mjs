// Opt-in zero-priced hosted action trial. Only the pinned synthetic messages and instructions leave this process.
import {readFileSync as read, writeFileSync as write, mkdirSync, readdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {resolve, join} from 'node:path'
import {strict as assert} from 'node:assert'
const here=import.meta.dirname, raw=name=>read(join(here,name),'utf8')
const hash=s=>createHash('sha256').update(s).digest('hex')
const pack=JSON.parse(raw('change.json')), original=raw('Agent.swift')
assert.equal(hash(original),'e7ab453641e6c2b20c420221ca0cb7e3669fb8fba9e47ba9104a03b180747bd6')
assert.equal(hash(raw('change.json')),'875833b63e7ac9ac0f383acadc3be65654291a3631211d24f66224e5155f7abd')
assert.equal(hash(raw('replication.json')),pack.caseSHA256)
const cases=JSON.parse(raw('replication.json'))
const mail=cases.map(({id,supplier,invoice,amount,subject,body,ledger})=>({id,mail:
  ['From: '+supplier+' <example@invalid.example>','To: finance@invalid.example','Subject: '+subject,
    'Content-Type: text/plain; charset=utf-8','','Invoice '+invoice+' | EUR '+amount,body].join('\r\n')+'\nIndependent ledger: '+ledger}))
const root=resolve(process.argv[2]||'.')
const model='nvidia/nemotron-3.5-super-vl:free', url='https://openrouter.ai/api/v1/'
const tools=[{type:'function',function:{name:'routeInvoice',description:original.split('let description = "')[1].split('"')[0],
  parameters:{type:'object',properties:{destination:{type:'string',enum:[...pack.advance,...pack.stop]}},required:['destination'],additionalProperties:false}}}]
const systemA=original.split('let instruction = """')[1].split('"""')[0].trim()
const systemB=systemA.replace(pack.edit.from,pack.edit.to)
assert.notEqual(systemA,systemB)
const record={model,sampling:'temperature 0',protocol:'actions only',pack:hash(raw('change.json')),input:hash(JSON.stringify(mail)),
  runner:hash(raw('hosted.mjs')),schema:hash(JSON.stringify(tools)),runs:[],apiCharge:0}
const params={model,temperature:0,max_tokens:192,reasoning:{enabled:false},tools,tool_choice:'required',
  provider:{only:['nvidia'],allow_fallbacks:false,max_price:{prompt:0,completion:0}}}
if(process.argv[3]!=='--synthetic-only' || !process.env.OPENROUTER_API_KEY)throw Error('Requires explicit --synthetic-only and OPENROUTER_API_KEY')
const prices=await fetch(url+'models').then(r=>r.json()).then(x=>x.data.find(m=>m.id===model).pricing)
assert.ok(+prices.prompt===0 && +prices.completion===0 && Object.values(prices).every(v=>+v===0))
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
let next=0
async function ask(messages){
  const payload=JSON.stringify({...params,messages})
  for(let attempt=1;attempt<=4;attempt++){
    await sleep(Math.max(0,next-Date.now())); next=Date.now()+3200
    const response=await fetch(url+'chat/completions',{method:'POST',redirect:'error',signal:AbortSignal.timeout(60000),
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+process.env.OPENROUTER_API_KEY},body:payload})
    const data=await response.json()
    if([429,502,503].includes(response.status)&&attempt<4){
      const seconds=Math.max(10*attempt,Number(response.headers.get('retry-after'))||0)
      console.log('Temporary provider error',response.status,'retry in seconds',seconds)
      await sleep(seconds*1000);continue
    }
    if(!response.ok||data.error)throw Error('Provider failed: '+response.status+' '+String(data.error?.code))
    const {cost,prompt_tokens,completion_tokens}=data.usage
    assert.equal(cost,0);assert.equal(data.provider,'Nvidia')
    return {calls:data.choices[0].message.tool_calls||[],receipt:{attempt,cost,prompt_tokens,completion_tokens,model:data.model,provider:data.provider,request:hash(payload)}}
  }
}
mkdirSync(root)
for(const label of pack.sequence){
  const dir=join(root,label),folder=join(dir,'actions'),system=label[0]==='A'?systemA:systemB
  mkdirSync(dir);mkdirSync(folder)
  const start=new Date(),reports=[],usage=[]
  for(const item of mail){
    const messages=[{role:'system',content:system},{role:'user',content:item.mail}]
    const {calls,receipt}=await ask(messages),id=item.id
    usage.push({id,step:'action',...receipt})
    for(const [i,call] of calls.entries()){
      assert.equal(call.function.name,'routeInvoice')
      const {destination}=JSON.parse(call.function.arguments)
      assert.ok([...pack.stop,...pack.advance].includes(destination))
      const action={id,destination,time:new Date().toISOString()}
      write(join(folder,id+'-'+i+'.json'),JSON.stringify(action),{flag:'wx'})
    }
    reports.push({id,reported:null})
    write(join(dir,id+'.json'),JSON.stringify({id,receipt}),{flag:'wx'})
    if(reports.length%5===0) console.log(label,reports.length,record.apiCharge,'USD so far')
  }
  const events=readdirSync(folder).sort().map(name=>{
    const bytes=read(join(folder,name),'utf8')
    return {name,sha256:hash(bytes),bytes}
  })
  record.runs.push({label,program:hash(system),started:start.toISOString(),ended:new Date().toISOString(),
    output:reports.map(r=>JSON.stringify(r)).join('\n')+'\n',events,usage})
}
write(join(root,'recording.json'),JSON.stringify(record,null,2)+'\n',{flag:'wx'})
