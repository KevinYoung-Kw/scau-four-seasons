// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {siteRecords} from '../scripts/audio/ripple-site'

test('rhythm / website accepts only hash-matched recordings referenced by world entities',()=>{
  const entities=[{rhythm:{songs:['lagoon','orbit']}},{rhythm:{songs:['orbit']}}]
  const records:Record<string,string>={},files:Record<string,{sha256:string}>={}
  const data=new Map<string,Buffer>()
  for(const id of ['lagoon','orbit','jackets']){
    const bytes=readFileSync('art/ripple/'+id+(id==='jackets'?'.webp':'.mp3'))
    const sha256=createHash('sha256').update(bytes).digest('hex')
    const path='models/ripple-'+id+'.'+sha256.slice(0,12)+'.bin'
    records[id]=path;files[path]={sha256};data.set(path,bytes)
  }
  const read=(path:string)=>data.get(path)!
  assert.deepEqual(siteRecords(entities,records,files,read),new Set(data.keys()))
  assert.equal(siteRecords([],undefined,{},read).size,0)
  assert.throws(()=>siteRecords(entities,undefined,files,read))
  assert.throws(()=>siteRecords([],{...records},files,read))
  assert.throws(()=>siteRecords(entities,{...records,soda:records.orbit},files,read))
  assert.throws(()=>siteRecords(entities,{...records,orbit:records.lagoon},files,read))
  assert.throws(()=>siteRecords(entities,records,{...files,[records.orbit]:{sha256:'0'.repeat(64)}},read))
  assert.throws(()=>siteRecords(entities,records,files,()=>read(records.jackets)))
  assert.throws(()=>siteRecords(entities,records,files,()=>read(records.lagoon)))
})
