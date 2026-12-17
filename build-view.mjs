// Pass a fresh HTML destination, then one or more recordings. No network or model calls.
import {readFileSync as read, writeFileSync as write} from 'node:fs'
import {join} from 'node:path'
import {strict as assert} from 'node:assert'
import {verify,pack,cases} from './verify-change.mjs'
const [dest,...sources]=process.argv.slice(2)
assert.ok(dest && sources.length,'Provide a new HTML path and at least one recording.')
const studies=sources.map(path=>{
  const record=JSON.parse(read(path,'utf8'))
  return {record,result:verify(record)}
})
const payload=JSON.stringify({studies,pack,cases}).replaceAll('<','\\u003c')
const html=read(join(import.meta.dirname,'change-view.html'),'utf8')
assert.equal(html.split('__GIVMARK_RECORDS__').length,2)
write(dest,html.replace('__GIVMARK_RECORDS__',()=>payload),{flag:'wx'})
