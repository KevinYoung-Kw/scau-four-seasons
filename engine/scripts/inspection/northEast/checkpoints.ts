// SPDX-License-Identifier: MIT
// Recreate the signed bridge/field upgrade, never transplant a whole
// checkpoint table from a separate map workspace.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'

const file='content/campus/checkpoints.json'
const base='1e58a39de9419d4f3f3f5ff7b18d700f105b08e3'
const from='0a202b9ef03bcd8531e41cf00b3526fd53b0c5d6b5ff106c5f8dcdf1969d4dc8'
const to='909770c39132b360c3b230f53824b2b86be44b943013943b8ac4d5fb21f3b05f'
const prior=execFileSync('git',['show',base+':engine/'+file],{encoding:'utf8'})
const changes=['taishan-northfield','taishan-eastapproach']
const data=loadSources('campus')
for(const input of data)delete input.upgrades
const current=compile(data,'campus')
assert.equal(current.compatibility,to,'This script only applies to the assembled north/east release')
assert(current.models.northfield&&current.models.eastapproach)
type Rule={from:string[];groundSets:string[];to:string}
const original:Rule[]=JSON.parse(prior)
assert(original.every(r=>r.to===from&&r.groundSets.length))
const newest={from:[from],groundSets:changes,to}
const field={from:["469da498af1f8ce138239bbc5286c9e916f636bab4904b0a9e991c17e8e78643"],groundSets:["taishan-eastapproach"],to}
const expected=[...original.map(r=>({...r,to,groundSets:[...r.groundSets,...changes]})),newest,field]
const both=prior.trimEnd().slice(0,-2).replaceAll(from,to)
  .replace(/"groundSets": \[([^\]]+)\]/g,'"groundSets": [$1, "'+changes.join('", "')+'"]')+
  ',\n  {\n    "from": ["'+from+'"],\n    "groundSets": ["'+changes.join('", "')+'"],\n    "to": "'+to+'"\n  }\n]\n'
const out=both.trimEnd().slice(0,-2)+',\n  '+JSON.stringify(field)+'\n]\n'
assert.deepEqual(JSON.parse(out),expected)
const installed=readFileSync(file,'utf8')
if(process.argv.includes('--write')){
  assert(installed===prior||installed===out,'Reconcile the independently edited rules first')
  if(installed!==out)writeFileSync(file,out)
}else assert.equal(installed,out)
console.log('Verified',expected.length,'upgrade rules from',expected.flatMap(r=>r.from).length,'revisions')
