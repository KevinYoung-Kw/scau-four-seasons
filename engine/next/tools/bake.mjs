// SPDX-License-Identifier: MIT
// From engine/ after npm ci: node next/tools/bake.mjs
// Bake the campus and vehicles from the checked-in geometry. The character,
// joint and sound pipelines have separate inputs and lifecycles.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {copyFileSync,mkdirSync,readFileSync,statSync} from 'node:fs'
import {dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const root=fileURLToPath(new URL('../../',import.meta.url))
const local=resolve(root,'local/v15')
const fleet=resolve(local,'rebind/fleet')
const read=path=>readFileSync(resolve(root,path))
const json=path=>JSON.parse(read(path).toString('utf8'))
const sha=path=>createHash('sha256').update(read(path)).digest('hex')

// The atlas assembly and the vehicle tools retain large working meshes.
// Run in sequence so that each stage releases its entire heap on exit.
for(const script of ['assets.ts','ground.ts','clearance.ts','car.mjs','fleet/cars.mjs','fleet/bikes.mjs','fleet/work.mjs','fleet/shuttle.mjs']){
  const args=script.endsWith('.ts')?['--import','tsx']:[]
  execFileSync(process.execPath,[...args,'next/tools/'+script],{cwd:root,stdio:'inherit'})
}

const car=json(local+'/rebind/car-binding.json')
assert.equal(sha(car.source),car.sourceSHA256)
assert.equal(sha(local+'/rebind/car.glb'),car.shellSHA256)
for(const file of ['web/east.bin','web/east.json','web/apron.json','web/clearance.json','web/atlas.json','rebind/car-NOTICE.txt']){
  assert(statSync(resolve(local,file)).size>0,file)
}

// Special vehicles carry per-mesh credits. Ship the authors' original MIT
// terms, source notes and the emblem exception alongside the other packs.
for(const path of ['LICENSE-MIT','content/campus/LICENSE-MIT','content/campus/CREDITS.md','art/NOTICE.md',
    'LICENSING.md','docs/campus-fleet76.md','docs/huashan-depot.md','docs/hn001.md','next/docs/work.md']){
  const target=resolve(fleet,'licenses/work/engine',path)
  mkdirSync(dirname(target),{recursive:true})
  copyFileSync(resolve(root,path),target)
}
const ids=[
  'cove','wagon','sedan','hatch','fastback',
  'blue','yellow','cycle','moped','clean.mint','f76Gale','f76Breeze','f76Pearl','f76Ruby','f76Cloud','f76Plum','f76Maple',
  'f76Arrow','f76Arrow26','f76Furrow','f76Orchard','f76Post','hsCanopyTrike','hsparcel42','hn001',
  'coach','s76zijing','cart'
]
for(const id of ids){
  const mount=json(fleet+'/'+id+'.json')
  assert.equal(mount.id,id)
  assert.equal(sha(mount.source),mount.sourceSHA256,id+' geometry provenance')
  assert(mount.license&&mount.wheels?.length&&mount.seats&&(mount.seats.length||id==='hn001'),id)
  assert(statSync(fleet+'/'+id+'.glb').size>0,id)
}
console.log('Campus ready:',json(local+'/web/atlas.json').pages.length,'pages,',
  json(local+'/web/apron.json').length,'support triangles, So7 +',ids.length,'fleet models')
