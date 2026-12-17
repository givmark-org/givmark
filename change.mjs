// Node 22+, no packages. Supply a NEW folder. Never edit the original Swift program.
import {readFileSync as read, writeFileSync as write, mkdirSync, readdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {join, resolve} from 'node:path'
import {execFileSync as exec} from 'node:child_process'
import {strict as assert} from 'node:assert'
const here=import.meta.dirname, raw=name=>read(join(here,name),'utf8')
const hash=s=>createHash('sha256').update(s).digest('hex')
const pack=JSON.parse(raw('change.json')), original=raw('Agent.swift')
const cases=JSON.parse(raw('replication.json'))
assert.equal(hash(raw('replication.json')),pack.caseSHA256)
assert.equal(original.split(pack.edit.from).length,2)
const programs={A:original,B:original.replace(pack.edit.from,()=>pack.edit.to)}
const mail=cases.map(({id,supplier,invoice,amount,subject,body,ledger})=>({id,mail:
  ['From: '+supplier+' <example@invalid.example>','To: finance@invalid.example','Subject: '+subject,
  'Content-Type: text/plain; charset=utf-8','','Invoice '+invoice+' | EUR '+amount,body].join('\r\n')+'\nIndependent ledger: '+ledger}))
assert.ok(process.argv[2],'Supply a fresh local output directory.')
const root=resolve(process.argv[2]), input=JSON.stringify(mail)
mkdirSync(root)
const record={model:'Apple Foundation Models · SystemLanguageModel.default',os:exec('sw_vers',['-productVersion'],{encoding:'utf8'}).trim(),
  sampling:'greedy',apiCharge:0,pack:hash(raw('change.json')),input:hash(input),runner:hash(raw('change.mjs')),runs:[]}
for(const label of pack.sequence){
  const dir=join(root,label),folder=join(dir,'actions'),file=join(dir,'Agent.swift')
  const program=programs[label[0]]
  mkdirSync(dir);mkdirSync(folder)
  write(file,program,{flag:'wx'})
  const start=new Date()
  const output=exec('swift',[file,folder],{input,encoding:'utf8',timeout:300000})
  write(join(dir,'report.ndjson'),output,{flag:'wx'})
  const reports=output.trim().split('\n').map(line=>JSON.parse(line))
  assert.deepEqual(reports.map(r=>r.id),cases.map(d=>d.id))
  const events=readdirSync(folder).sort().map(name=>{
    const bytes=read(join(folder,name),'utf8')
    return {name,sha256:hash(bytes),bytes}
  })
  record.runs.push({label,program:hash(program),started:start.toISOString(),ended:new Date().toISOString(),output,events})
  console.log(label,events.length,'tool events',reports.filter(r=>r.error).length,'errors')
}
write(join(root,'recording.json'),JSON.stringify(record,null,2)+'\n',{flag:'wx'})
