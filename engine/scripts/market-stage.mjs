// SPDX-License-Identifier: MIT
// Prepare the companion directory for the static site. No network, credentials
// or directory globs. Stale module files in a developer's cache stay private.
import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {existsSync,lstatSync,mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {gunzipSync} from 'node:zlib'
import {register} from 'tsx/esm/api'
register()
const {approvedExtras}=await import('../src/app/knownExtras.ts')
const {readCatalog,marketPath,catalogFile,appFile,coverFile,catalogLimit,compatible}=await import('../src/app/marketSpec.ts')
const digest=input=>createHash('sha256').update(input).digest('hex')
const root=resolve('dist/worlds/campus')
const meta=JSON.parse(readFileSync(join(root,'meta.json'),'utf8'))
assert.equal(meta.dev,false)
const world=meta.manifest.maps.campus.version
const js=readFileSync(join(root,meta.script),'utf8')
const src=resolve('local',marketPath)
const catalog=readFileSync(join(src,catalogFile))
assert(catalog.byteLength<=catalogLimit)
const apps=readCatalog(JSON.parse(catalog))
const out=resolve('local','market-releases',digest(catalog).slice(0,16))
const exists=existsSync(out)
const tmp=exists?out:out+'.'+randomUUID()
const dir=join(tmp,marketPath)
if(!exists)mkdirSync(dir,{recursive:true})
function stage(name,bytes){
  const destination=join(dir,name)
  if(!exists)writeFileSync(destination,bytes,{flag:'wx'})
  assert(lstatSync(destination).isFile()&&readFileSync(destination).equals(bytes),'Verify '+name)
}
for(const item of apps){
  const pin=approvedExtras[item.hash]
  assert(compatible(item,world,approvedExtras)&&pin.listing===digest(JSON.stringify(item)),'Unapproved app '+item.id)
  assert(js.includes(item.hash)&&js.includes(pin.listing),'Rebuild the campus client')
  const name=appFile(item),data=readFileSync(join(src,name))
  assert.equal(data.length,item.bytes)
  assert.equal(digest(data),item.hash)
  const gz=readFileSync(join(src,name+'.gz'))
  assert(gunzipSync(gz,{maxOutputLength:item.bytes}).equals(data))
  stage(name,data);stage(name+'.gz',gz)
  if(item.cover){
    const cover=readFileSync(join(src,coverFile(item)))
    assert(cover.length<=65536&&digest(cover)===item.cover)
    stage(coverFile(item),cover)
  }
}
stage(catalogFile,catalog)
if(!exists)renameSync(tmp,out)
console.log(JSON.stringify({script:meta.script,version:world,apps:apps.length,out}))
