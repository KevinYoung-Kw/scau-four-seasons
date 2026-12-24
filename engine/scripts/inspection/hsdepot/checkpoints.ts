// SPDX-License-Identifier: MIT
// Rebuild only this release's signed upgrade table. Never rewrite a later
// edition or an independently edited rule to fit this historical district.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'

const file='content/campus/checkpoints.json'
const base='f95618f01bcd53fdd6eea5b169de0c740aaf7a26'
const prior=execFileSync('git',['show',base+':engine/'+file],{encoding:'utf8'})
type Rule={to:string;from:string[];groundSets?:string[];parkedTag?:string|string[]}
const before:Rule[]=JSON.parse(prior)
const old=before[0].to,tag='depot.parked'
assert.equal(old,'e0ffa0b116415714b02be54fc9e5c85657a60048f88b5e1a16ab09eff23a0230')
assert(before.every(r=>r.to===old))
assert.deepEqual(Object.keys(before.at(-1)!).sort(),['from','to'])
const inputs=loadSources('campus')
for(const input of inputs)delete input.upgrades
const current=compile(inputs,'campus')
assert.equal(current.entities.filter(e=>e.tags?.includes(tag)).length,29)
const to=current.compatibility
assert.notEqual(to,old)
const expected=before.map((r,i)=>{
  const parked=typeof r.parkedTag==='string'?[r.parkedTag]:r.parkedTag??[]
  // Prepend to the longer, vertical lists without reordering their rows.
  const parkedTag=!parked.length?tag:parked.length>2?[tag,...parked]:[...parked,tag]
  // Saves predating the old delivery court already project against
  // that complete site. Later ones need only its bank and corner pier.
  const groundSets=r.groundSets?.includes('huashan-lower-courts')?
    r.groundSets:[...(r.groundSets??[]),'parcel-bank']
  const from=i===before.length-1?[...r.from,old]:r.from
  return {...r,from,to,parkedTag,groundSets}
})

// Keep the previous multiline/compact layout to make the diff reviewable.
const text=prior.split('\n  {\n').map((chunk,i)=>{
  if(!i)return chunk
  const {parkedTag,from,groundSets}=expected[i-1]
  const add=(key:string,val:unknown)=>{
    const value=JSON.stringify(val).replaceAll('","','", "')
    const pattern=new RegExp('"'+key+'": (\\[[^\\]]+\\]|"parcel42")')
    if(!pattern.test(chunk))chunk=chunk.replace('"to":','"'+key+'": '+value+',\n    "to":')
    else chunk=chunk.replace(pattern,(_,body)=>'"'+key+'": '+(body.includes('\n')?
      JSON.stringify(val,null,2).replaceAll('\n','\n    '):value))
  }
  add('parkedTag',parkedTag)
  if(!groundSets.includes('huashan-lower-courts'))add('groundSets',groundSets)
  if(i===before.length)add('from',from)
  return chunk.replace('"to": "'+old+'"','"to": "'+to+'"')
}).join('\n  {\n')
assert.deepEqual(JSON.parse(text),expected)
const mounted=readFileSync(file,'utf8')
if(process.argv.includes('--write')&&mounted===prior)writeFileSync(file,text)
else if(mounted!==text)throw Error('Checkpoint rules differ. Rebase the migration before writing.')
const checked=compile(loadSources('campus'),'campus')
assert.equal(checked.compatibility,to)
console.log(checked.version,to,checked.upgrades?.flatMap(r=>r.from).length,'accepted')
